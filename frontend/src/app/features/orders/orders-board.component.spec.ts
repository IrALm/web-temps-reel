import {DatePipe, DecimalPipe, NgTemplateOutlet} from '@angular/common';
import {HttpErrorResponse} from '@angular/common/http';
import {CUSTOM_ELEMENTS_SCHEMA, signal} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {FormsModule} from '@angular/forms';
import {ActivatedRoute, convertToParamMap} from '@angular/router';
import type {OrderStatus, SessionUser, UserRole} from '@resto/shared';
import {AuthService} from '../../core/services/auth.service';
import {MenuApiService, type MenuItemWithId} from '../../core/services/menu-api.service';
import {OrdersApiService, type OrderWithId} from '../../core/services/orders-api.service';
import {RealtimeOrdersService} from '../../core/services/realtime-orders.service';
import {RestaurantService} from '../../core/services/restaurant.service';
import {UsersApiService} from '../../core/services/users-api.service';
import {OrdersBoardComponent} from './orders-board.component';

const MENU: MenuItemWithId[] = [
  {id: 'steak', name: 'Steak frites', price: 15, category: 'Plats', stationId: 'chaud'},
  {id: 'salade', name: 'Salade César', price: 11, category: 'Entrées', stationId: 'froid'},
  {id: 'cafe', name: 'Café', price: 3, category: 'Boissons', stationId: 'bar'},
];

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

function order(id: string, status: OrderStatus, overrides: Partial<OrderWithId> = {}): OrderWithId {
  return {
    id,
    tableNumber: 7,
    waiterId: 'seed-waiter',
    items: [{menuItemId: 'steak', quantity: 1, constraints: []}],
    status,
    createdAt: minutesAgo(1),
    updatedAt: minutesAgo(1),
    ...overrides,
  };
}

/** Membres protégés du composant utilisés par les tests (logique sans équivalent visible simple). */
type Board = {
  table: number | null;
  now: ReturnType<typeof signal<number>>;
  station: ReturnType<typeof signal<string>>;
  readyToast: () => OrderWithId | null;
  confirmingCancel: () => string | null;
  myReady: () => OrderWithId[];
  myActive: () => OrderWithId[];
  incQty(id: string): void;
  submitOrder(): Promise<void>;
  cancel(order: OrderWithId): Promise<void>;
  age(order: OrderWithId): '' | 'warn' | 'late';
  visibleItems(order: OrderWithId): OrderWithId['items'];
  orderConstraints(order: OrderWithId): string[];
  clock(ms: number): string;
};

describe('OrdersBoardComponent', () => {
  let fixture: ComponentFixture<OrdersBoardComponent>;
  let el: HTMLElement;
  let board: Board;
  let orders: ReturnType<typeof signal<OrderWithId[]>>;
  let realtime: {
    orders: typeof orders;
    mode: ReturnType<typeof signal>;
    setMode: ReturnType<typeof vi.fn>;
    teardown: ReturnType<typeof vi.fn>;
  };
  let ordersApi: {create: ReturnType<typeof vi.fn>; updateStatus: ReturnType<typeof vi.fn>};

  async function render(role: UserRole, initial: OrderWithId[] = [], queryParams: Record<string, string> = {}) {
    const user: SessionUser = {id: `seed-${role}`, name: role, role};
    orders = signal(initial);
    realtime = {orders, mode: signal('websocket'), setMode: vi.fn().mockResolvedValue(undefined), teardown: vi.fn()};
    ordersApi = {
      create: vi.fn().mockResolvedValue(order('o-new', 'pending')),
      updateStatus: vi.fn().mockResolvedValue({}),
    };
    TestBed.configureTestingModule({
      providers: [
        {provide: AuthService, useValue: {user: signal(user)}},
        {provide: RealtimeOrdersService, useValue: realtime},
        {provide: OrdersApiService, useValue: ordersApi},
        {provide: MenuApiService, useValue: {list: vi.fn().mockResolvedValue(MENU)}},
        {provide: UsersApiService, useValue: {list: vi.fn().mockResolvedValue([])}},
        {
          provide: RestaurantService,
          useValue: {
            load: vi.fn().mockResolvedValue({}),
            stations: signal([
              {id: 'chaud', name: 'Chaud', warnMinutes: 10, lateMinutes: 20},
              {id: 'froid', name: 'Froid', warnMinutes: 5, lateMinutes: 8},
            ]),
            station(id: string | null | undefined) {
              return this.stations().find((s: {id: string}) => s.id === id);
            },
          },
        },
        {provide: ActivatedRoute, useValue: {snapshot: {queryParamMap: convertToParamMap(queryParams)}}},
      ],
    });
    // Coquille, sélecteur de mode, panneau réseau et vue responsable : hors sujet ici.
    TestBed.overrideComponent(OrdersBoardComponent, {
      set: {imports: [FormsModule, DatePipe, DecimalPipe, NgTemplateOutlet], schemas: [CUSTOM_ELEMENTS_SCHEMA]},
    });
    fixture = TestBed.createComponent(OrdersBoardComponent);
    el = fixture.nativeElement;
    board = fixture.componentInstance as unknown as Board;
    await fixture.whenStable();
  }

  afterEach(() => {
    fixture?.destroy();
    localStorage.clear();
  });

  it('démarre le temps réel dans le mode mémorisé et le coupe en quittant la page', async () => {
    await render('waiter');

    expect(realtime.setMode).toHaveBeenCalledWith('websocket');
    fixture.destroy();
    expect(realtime.teardown).toHaveBeenCalled();
  });

  describe('serveur', () => {
    it('pré-remplit la table quand on arrive depuis la salle 3D', async () => {
      await render('waiter', [], {table: '12'});
      expect(board.table).toBe(12);
    });

    it('ignore un numéro de table hors limites dans l’URL', async () => {
      await render('waiter', [], {table: '5000'});
      expect(board.table).toBeNull();
    });

    it('ne suit que ses propres commandes, les prêtes en premier', async () => {
      await render('waiter', [
        order('mine-pending', 'pending', {waiterId: 'seed-waiter'}),
        order('mine-ready', 'ready', {waiterId: 'seed-waiter'}),
        order('other', 'ready', {waiterId: 'seed-waiter-2'}),
      ]);

      expect(board.myReady().map((o) => o.id)).toEqual(['mine-ready']);
      expect(board.myActive().map((o) => o.id)).toEqual(['mine-pending']);
      expect(el.querySelectorAll('.tcard')).toHaveLength(2);
    });

    describe('envoi d’une commande', () => {
      it('refuse sans numéro de table', async () => {
        await render('waiter');
        board.incQty('steak');

        await board.submitOrder();
        fixture.detectChanges();

        expect(ordersApi.create).not.toHaveBeenCalled();
        expect(el.textContent).toContain('Indiquez un numéro de table entre 1 et 999.');
      });

      it('refuse une commande vide', async () => {
        await render('waiter');
        board.table = 7;

        await board.submitOrder();
        fixture.detectChanges();

        expect(ordersApi.create).not.toHaveBeenCalled();
        expect(el.textContent).toContain('Ajoutez au moins un plat avec le bouton +.');
      });

      it('envoie les plats choisis puis vide le formulaire', async () => {
        await render('waiter');
        board.table = 7;
        board.incQty('steak');
        board.incQty('steak');
        board.incQty('cafe');

        await board.submitOrder();
        fixture.detectChanges();

        expect(ordersApi.create).toHaveBeenCalledWith({
          tableNumber: 7,
          items: [
            {menuItemId: 'steak', quantity: 2, constraints: []},
            {menuItemId: 'cafe', quantity: 1, constraints: []},
          ],
        });
        expect(board.table).toBeNull();
        expect(el.textContent).toContain('Commande envoyée en cuisine pour la table 7.');
      });

      it("garde le formulaire et affiche l'erreur du serveur", async () => {
        await render('waiter');
        ordersApi.create.mockRejectedValue(new HttpErrorResponse({status: 403}));
        board.table = 7;
        board.incQty('steak');

        await board.submitOrder();
        fixture.detectChanges();

        expect(board.table).toBe(7);
        expect(el.textContent).toContain("Votre rôle ne permet pas d'effectuer cette action.");
      });
    });

    it('prévient le serveur quand une de ses commandes devient prête', async () => {
      await render('waiter', [order('o1', 'in_preparation')]);

      orders.set([order('o1', 'ready')]);
      await fixture.whenStable();

      expect(board.readyToast()?.id).toBe('o1');
      expect(el.querySelector('.ready-toast')).not.toBeNull();
    });

    it("ne prévient pas pour une commande déjà prête à l'ouverture", async () => {
      await render('waiter', [order('o1', 'ready')]);
      expect(board.readyToast()).toBeNull();
    });

    it("demande un second clic avant d'annuler", async () => {
      const o = order('o1', 'pending');
      await render('manager', [o]);

      await board.cancel(o);
      expect(board.confirmingCancel()).toBe('o1');
      expect(ordersApi.updateStatus).not.toHaveBeenCalled();

      await board.cancel(o);
      expect(ordersApi.updateStatus).toHaveBeenCalledWith('o1', 'pending', 'cancelled');
    });
  });

  describe('cuisine', () => {
    const count = (status: string) => el.querySelector(`section[data-s="${status}"] .n`)!.textContent!.trim();

    it('répartit les commandes en quatre colonnes', async () => {
      await render('cook', [
        order('a', 'pending'),
        order('b', 'pending'),
        order('c', 'in_preparation'),
        order('d', 'ready'),
        order('e', 'served'),
        order('f', 'cancelled'),
      ]);

      expect([count('pending'), count('in_preparation'), count('ready'), count('served')]).toEqual([
        '2',
        '1',
        '1',
        '1',
      ]);
    });

    it('lance la préparation depuis la colonne « À préparer »', async () => {
      await render('cook', [order('a', 'pending')]);

      el.querySelector<HTMLButtonElement>('section[data-s="pending"] .t-act.go')!.click();

      expect(ordersApi.updateStatus).toHaveBeenCalledWith('a', 'pending', 'in_preparation');
    });

    it("n'affiche au poste choisi que ses plats", async () => {
      const mixed = order('m', 'pending', {
        items: [
          {menuItemId: 'steak', quantity: 1, constraints: []},
          {menuItemId: 'salade', quantity: 1, constraints: []},
        ],
      });
      await render('cook', [mixed, order('only-steak', 'pending')]);

      board.station.set('froid');
      fixture.detectChanges();

      expect(board.visibleItems(mixed).map((i) => i.menuItemId)).toEqual(['salade']);
      expect(count('pending')).toBe('1');
    });

    it('signale les commandes en attente selon les seuils du poste', async () => {
      await render('cook');
      const steak = order('s', 'pending', {createdAt: minutesAgo(12)}); // Chaud : 10 / 20 min
      const salade = order('f', 'pending', {
        createdAt: minutesAgo(9), // Froid : 5 / 8 min
        items: [{menuItemId: 'salade', quantity: 1, constraints: []}],
      });

      expect(board.age(steak)).toBe('warn');
      expect(board.age(salade)).toBe('late');
      expect(board.age(order('n', 'pending'))).toBe('');
      expect(board.age(order('r', 'ready', {createdAt: minutesAgo(60)}))).toBe('');
    });

    it('formate les chronos', async () => {
      await render('cook');
      expect(board.clock(65_000)).toBe('01:05');
      expect(board.clock(100 * 60_000)).toBe('100 min');
    });

    it('préfixe les précisions par le plat quand la commande en a plusieurs', async () => {
      await render('cook');

      expect(
        board.orderConstraints(
          order('x', 'pending', {items: [{menuItemId: 'steak', quantity: 1, constraints: ['saignant']}]}),
        ),
      ).toEqual(['saignant']);
      expect(
        board.orderConstraints(
          order('y', 'pending', {
            items: [
              {menuItemId: 'steak', quantity: 1, constraints: ['saignant']},
              {menuItemId: 'salade', quantity: 1, constraints: ['sans oignon']},
            ],
          }),
        ),
      ).toEqual(['Steak frites : saignant', 'Salade César : sans oignon']);
    });
  });
});
