import {CUSTOM_ELEMENTS_SCHEMA, signal} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import type {RestaurantTable} from '@resto/shared';
import {AuthService} from '../../core/services/auth.service';
import {FloorStateService} from '../../core/services/floor-state.service';
import {MenuApiService} from '../../core/services/menu-api.service';
import type {OrderWithId} from '../../core/services/orders-api.service';
import {RestaurantService} from '../../core/services/restaurant.service';
import {ThemeService} from '../../core/services/theme.service';
import {UsersApiService} from '../../core/services/users-api.service';
import {FloorComponent, ordersOfTable} from './floor.component';

/**
 * Le runner Angular ne permet pas de remplacer le module relatif './floor-scene'
 * (vi.mock). Le composant est donc testé comme sur un appareil sans WebGL : tout
 * fonctionne, sauf la scène 3D elle-même, couverte par les tests E2E de la salle.
 */
const table = (
  number: number,
  zone: string,
  status: RestaurantTable['status'],
  capacity: number,
  guests = 0,
): RestaurantTable => ({
  number,
  capacity,
  zone,
  x: 0,
  z: 0,
  rotation: 0,
  shape: 'round',
  status,
  guests,
  groupName: null,
  occupiedSince: status === 'occupied' ? new Date(Date.now() - 30 * 60_000) : null,
  reservationName: null,
  reservationTime: null,
  reservationGuests: null,
  updatedAt: new Date(),
});

const order = (id: string, tableNumber: number, status: OrderWithId['status'], minutesAgo = 5): OrderWithId => ({
  id,
  tableNumber,
  waiterId: 'bob',
  status,
  items: [{menuItemId: 'steak', quantity: 1, constraints: []}],
  createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  updatedAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
});

const LEVELS = [
  {
    id: 'rdc',
    name: 'RDC',
    style: 'ground',
    zones: [
      {key: 'salle', label: 'Salle'},
      {key: 'terrasse', label: 'Terrasse'},
    ],
  },
  {id: 'etage', name: 'Étage', style: 'indoor', zones: [{key: 'salle-etage', label: 'Salle étage'}]},
];

describe('FloorComponent (salle 3D)', () => {
  let fixture: ComponentFixture<FloorComponent>;
  let el: HTMLElement;
  let state: {
    tables: ReturnType<typeof signal<RestaurantTable[]>>;
    orders: ReturnType<typeof signal<OrderWithId[]>>;
    connection: ReturnType<typeof signal<string>>;
    loaded: ReturnType<typeof signal<boolean>>;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  };

  async function render({orders = [order('o2', 1, 'pending')], announceDelay = 60} = {}) {
    // Pas de contexte WebGL : la scène n'est pas créée.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.stubGlobal('matchMedia', () => ({matches: false, addEventListener: () => {}}));
    state = {
      tables: signal([
        table(1, 'salle', 'occupied', 4, 3),
        table(2, 'salle', 'free', 2),
        table(9, 'terrasse', 'reserved', 4),
        table(12, 'salle-etage', 'free', 4),
      ]),
      orders: signal(orders),
      connection: signal('live'),
      loaded: signal(true),
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        {provide: FloorStateService, useValue: state},
        {provide: AuthService, useValue: {user: signal({id: 'alice', name: 'Alice', role: 'manager'})}},
        {provide: ThemeService, useValue: {isDark: signal(false)}},
        {
          provide: RestaurantService,
          useValue: {
            levels: signal(LEVELS),
            stations: signal([]),
            config: signal({salleAnnounceDelaySec: announceDelay}),
            load: vi.fn().mockResolvedValue({}),
          },
        },
        {provide: MenuApiService, useValue: {list: vi.fn().mockResolvedValue([{id: 'steak', stationId: 'chaud'}])}},
        {provide: UsersApiService, useValue: {list: vi.fn().mockResolvedValue([{id: 'bob', name: 'Bob Waiter'}])}},
      ],
    });
    // Coquille et panneau de table remplacés : le panneau a sa propre spec.
    TestBed.overrideComponent(FloorComponent, {set: {imports: [], schemas: [CUSTOM_ELEMENTS_SCHEMA]}});
    fixture = TestBed.createComponent(FloorComponent);
    el = fixture.nativeElement;
    await fixture.whenStable();
  }

  const chips = () => [...el.querySelectorAll('.tlist button.chip')].map((b) => b.getAttribute('aria-label'));
  const buttonWith = (text: string) =>
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent!.trim().startsWith(text))!;

  afterEach(() => {
    fixture?.destroy();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('se synchronise avec le serveur et résume l’état du restaurant', async () => {
    await render();

    expect(state.connect).toHaveBeenCalled();
    const stats = el.querySelector('.stats')!.textContent!.replace(/\s+/g, ' ');
    expect(stats).toContain('1 occupées');
    expect(stats).toContain('2 libres');
    expect(stats).toContain('1 réservées');
    expect(stats).toContain('3 / 14 clients');
    expect(stats).toContain('1 commandes en cours');
  });

  it('liste les tables du niveau affiché, avec leur état lisible au lecteur d’écran', async () => {
    await render({orders: [order('o1', 1, 'ready'), order('o2', 2, 'pending')]});

    expect(chips()).toEqual([
      'Table 1, Occupée, 3/4, plat prêt au passe',
      'Table 2, Libre, 2 pl., commande en cours',
      'Table 9, Réservée, 4 pl.',
    ]);
  });

  it('explique l’absence de 3D et garde la liste des tables utilisable', async () => {
    await render();

    expect(el.querySelector('.scene-message')!.textContent).toContain("La 3D n'est pas disponible sur cet appareil");
    expect(chips()).toHaveLength(3);
  });

  it('sélectionne une table depuis la liste : panneau ouvert et zone cadrée', async () => {
    await render();

    el.querySelector<HTMLButtonElement>('.tlist button[aria-label^="Table 9"]')!.click();
    await fixture.whenStable();

    expect(el.querySelector('.tlist button[aria-label^="Table 9"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('app-table-panel')).not.toBeNull();
    expect(el.querySelector('.tgroup.dim .tgroup-l')!.textContent).toBe('Salle');

    el.querySelector<HTMLButtonElement>('.tlist button[aria-label^="Table 9"]')!.click();
    await fixture.whenStable();
    expect(el.querySelector('app-table-panel')).toBeNull();
  });

  it('cadre une zone puis change de niveau', async () => {
    await render();

    buttonWith('Terrasse').click();
    await fixture.whenStable();
    expect(buttonWith('Terrasse').getAttribute('aria-pressed')).toBe('true');

    el.querySelector<HTMLButtonElement>('.levels button[aria-label^="Étage"]')!.click();
    await fixture.whenStable();
    expect(chips()).toEqual(['Table 12, Libre, 4 pl.']);
    expect(el.querySelector('.tlist')!.getAttribute('aria-label')).toBe('Tables · Étage');
  });

  it('coupe la connexion temps réel en quittant la page', async () => {
    await render();
    fixture.destroy();

    expect(state.disconnect).toHaveBeenCalled();
  });

  describe('annonce en salle des commandes prêtes', () => {
    it('annonce une commande restée prête au-delà du délai, puis se ferme', async () => {
      await render({orders: [order('o1', 1, 'ready', 2)], announceDelay: 60});

      await vi.waitFor(() =>
        expect(el.querySelector('.salle-banner')!.textContent).toContain('Table 1 prête au passe, toujours pas servie'),
      );
      el.querySelector<HTMLButtonElement>('button[aria-label="Fermer l\'annonce"]')!.click();
      await fixture.whenStable();
      expect(el.querySelector('.salle-banner')).toBeNull();
    });

    it('n’annonce pas une commande servie avant l’échéance', async () => {
      await render({orders: [order('o1', 1, 'ready', 0)], announceDelay: 60});

      state.orders.set([order('o1', 1, 'served', 0)]);
      await fixture.whenStable();

      expect(el.querySelector('.salle-banner')).toBeNull();
    });

    it('mémorise le mode d’annonce choisi', async () => {
      await render();

      buttonWith('Muet').click();
      await fixture.whenStable();

      expect(localStorage.getItem('rc-salle-alert')).toBe('muet');
      expect(buttonWith('Muet').getAttribute('aria-pressed')).toBe('true');
      localStorage.clear();
    });
  });
});

describe('ordersOfTable', () => {
  it('garde les commandes de l’occupation en cours et toute commande encore active', () => {
    const t = table(1, 'salle', 'occupied', 4, 2);
    const before = order('ancienne-servie', 1, 'served', 120);
    const stillActive = order('ancienne-active', 1, 'pending', 120);
    const current = order('actuelle', 1, 'served', 5);
    const otherTable = order('autre', 2, 'pending', 5);

    expect(ordersOfTable(t, [before, stillActive, current, otherTable]).map((o) => o.id)).toEqual([
      'actuelle',
      'ancienne-active',
    ]);
  });

  it('sur une table libre, ne garde que les commandes actives', () => {
    const t = table(2, 'salle', 'free', 2);
    expect(ordersOfTable(t, [order('servie', 2, 'served'), order('active', 2, 'ready')]).map((o) => o.id)).toEqual([
      'active',
    ]);
  });
});
