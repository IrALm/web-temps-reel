import {DatePipe, registerLocaleData} from '@angular/common';
import {HttpErrorResponse} from '@angular/common/http';
import localeFr from '@angular/common/locales/fr';
import {CUSTOM_ELEMENTS_SCHEMA, LOCALE_ID, signal} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {Router, provideRouter} from '@angular/router';
import type {OrderStatus, UserRole} from '@resto/shared';
import {AuthService} from '../../core/services/auth.service';
import {MenuApiService, type MenuItemWithId} from '../../core/services/menu-api.service';
import {OrdersApiService, type OrderWithId} from '../../core/services/orders-api.service';
import {RealtimeOrdersService} from '../../core/services/realtime-orders.service';
import {UsersApiService} from '../../core/services/users-api.service';
import {BarChartComponent, DonutChartComponent, HeatmapComponent, LineChartComponent} from './charts';
import {DashboardComponent} from './dashboard.component';

/** Mercredi 4 novembre 2026, 14 h 30 (heure locale). */
const at = (month: number, day: number, hour: number, minute = 0) => new Date(2026, month - 1, day, hour, minute);
const NOW = at(11, 4, 14, 30);

const MENU: MenuItemWithId[] = [
  {id: 'steak', name: 'Steak frites', price: 15, category: 'Plats'},
  {id: 'creme', name: 'Crème brûlée', price: 7, category: 'Desserts'},
];

const order = (
  id: string,
  createdAt: Date,
  status: OrderStatus,
  waiterId: string,
  items: [string, number][],
  servedAfterMin = 0,
): OrderWithId => ({
  id,
  tableNumber: 5,
  waiterId,
  status,
  items: items.map(([menuItemId, quantity]) => ({menuItemId, quantity, constraints: []})),
  createdAt: createdAt.toISOString(),
  updatedAt: new Date(createdAt.getTime() + servedAfterMin * 60_000).toISOString(),
});

/** Service du jour (temps réel) : 30 € servis + 7 € en attente. */
const LIVE = [
  order('t1', at(11, 4, 12, 10), 'served', 'w1', [['steak', 2]], 20),
  order('t2', at(11, 4, 13, 40), 'pending', 'w2', [['creme', 1]]),
];
/** Historique : mercredi dernier avant 14 h 30, 15 €. */
const HISTORY = [order('h1', at(10, 28, 12, 0), 'served', 'w1', [['steak', 1]])];

class ResizeObserverStub {
  observe() {}
  disconnect() {}
}

describe('DashboardComponent (tableau de bord du responsable)', () => {
  let fixture: ComponentFixture<DashboardComponent>;
  let el: HTMLElement;
  let realtime: {
    orders: ReturnType<typeof signal<OrderWithId[]>>;
    mode: ReturnType<typeof signal<string>>;
    setMode: ReturnType<typeof vi.fn>;
    teardown: ReturnType<typeof vi.fn>;
  };
  let ordersApi: {history: ReturnType<typeof vi.fn>};
  let navigate: ReturnType<typeof vi.spyOn>;

  async function render(role: UserRole = 'manager', history: () => Promise<OrderWithId[]> = async () => HISTORY) {
    realtime = {orders: signal(LIVE), mode: signal('websocket'), setMode: vi.fn(), teardown: vi.fn()};
    // La promesse n'est créée qu'à l'appel (sinon un rejet passerait pour « non géré »).
    ordersApi = {history: vi.fn().mockImplementation(history)};
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {provide: LOCALE_ID, useValue: 'fr'},
        {provide: AuthService, useValue: {user: signal({id: 'me', name: 'Alice', role})}},
        {provide: RealtimeOrdersService, useValue: realtime},
        {provide: OrdersApiService, useValue: ordersApi},
        {provide: MenuApiService, useValue: {list: vi.fn().mockResolvedValue(MENU)}},
        {
          provide: UsersApiService,
          useValue: {
            list: vi.fn().mockResolvedValue([
              {id: 'w1', name: 'Bob Waiter', role: 'waiter'},
              {id: 'w2', name: 'Inès Waiter', role: 'waiter'},
            ]),
          },
        },
      ],
    });
    // Coquille et sélecteur de mode remplacés ; les graphiques restent réels.
    TestBed.overrideComponent(DashboardComponent, {
      set: {
        imports: [DatePipe, LineChartComponent, BarChartComponent, DonutChartComponent, HeatmapComponent],
        schemas: [CUSTOM_ELEMENTS_SCHEMA],
      },
    });
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fixture = TestBed.createComponent(DashboardComponent);
    el = fixture.nativeElement;
    await fixture.whenStable();
    if (role !== 'manager') return;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelector('.top li, [role="alert"]')).not.toBeNull();
    });
  }

  const text = (selector: string) => el.querySelector(selector)!.textContent!.replace(/\s+/g, ' ').trim();
  const stories = () => [...el.querySelectorAll('.ch-story')].map((p) => p.textContent!.replace(/\s+/g, ' ').trim());

  beforeEach(() => {
    registerLocaleData(localeFr);
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    fixture?.destroy();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('renvoie les autres rôles vers les commandes', async () => {
    await render('cook');
    expect(navigate).toHaveBeenCalledWith('/orders');
    expect(realtime.setMode).not.toHaveBeenCalled();
  });

  it("démarre le temps réel et charge l'historique de comparaison (même jour la semaine dernière)", async () => {
    await render();

    expect(navigate).not.toHaveBeenCalled();
    expect(realtime.setMode).toHaveBeenCalledWith('websocket');
    expect(ordersApi.history).toHaveBeenCalledWith(at(10, 28, 0), at(10, 29, 0));
  });

  it('raconte le service du jour et le compare à mercredi dernier', async () => {
    await render();

    expect(text('.hero-text')).toBe(
      "Aujourd'hui, 37 € de chiffre d'affaires sur 2 commandes, soit +147 % par rapport à mercredi dernier à la même heure.",
    );
    expect(stories()).toContain(
      "En ce moment, 1 commande en cuisine et 0 prête au passe. Temps moyen jusqu'au service : 20 min.",
    );
    // Accord au singulier : une seule commande par serveur et par heure de pointe.
    expect(stories()).toContain('Bob mène la salle avec 30 € sur 1 commande.');
    expect(stories()).toContain("C'est entre 12 h et 13 h que tout se joue : 1 commande, soit 50 % de la période.");
  });

  it('affiche les indicateurs avec leur évolution, en tenant compte du sens (moins d’annulations = mieux)', async () => {
    await render();

    const kpis = [...el.querySelectorAll('.kpi')].map((k) => ({
      label: k.querySelector('.kpi-l')!.textContent,
      value: k.querySelector('.kpi-v')!.textContent!.replace(/\s/g, ' '),
      tone: k.querySelector('.kpi-d')!.getAttribute('data-tone'),
    }));
    expect(kpis[0]).toEqual({label: "Chiffre d'affaires", value: '37 €', tone: 'up'});
    expect(kpis[1]).toEqual({label: 'Commandes', value: '2', tone: 'up'});
    expect(kpis.find((k) => k.label === "Jusqu'au service")!.value).toBe('20 min');
    // Aucune annulation des deux côtés : pas de comparaison possible.
    expect(kpis.find((k) => k.label === 'Annulées')).toEqual({label: 'Annulées', value: '0', tone: 'flat'});
  });

  it('change de période : recharge l’historique et met à jour le récit', async () => {
    await render();
    const sevenDays = [...el.querySelectorAll<HTMLButtonElement>('.periods button')].find((b) =>
      b.textContent!.includes('7 jours'),
    )!;

    sevenDays.click();
    await fixture.whenStable();

    expect(sevenDays.getAttribute('aria-pressed')).toBe('true');
    expect(ordersApi.history).toHaveBeenLastCalledWith(at(10, 22, 0), at(11, 4, 0));
    expect(text('.hero-text')).toMatch(/^Sur les 7 derniers jours, 37 € de chiffre d'affaires sur 2 commandes/);
  });

  it('filtre le classement des plats par la catégorie choisie dans l’anneau', async () => {
    await render();
    const dishes = () => [...el.querySelectorAll('.top .top-n')].map((n) => n.textContent);
    expect(dishes()).toEqual(['Steak frites', 'Crème brûlée']);

    [...el.querySelectorAll<HTMLButtonElement>('.legend button')]
      .find((b) => b.textContent!.includes('Desserts'))!
      .click();
    await fixture.whenStable();

    expect(dishes()).toEqual(['Crème brûlée']);
  });

  it('signale chaque événement temps réel reçu', async () => {
    await render();
    expect(text('.live')).toBe('En direct via WebSocket · en attente du premier événement');

    realtime.orders.set([...LIVE, order('t3', at(11, 4, 14, 25), 'pending', 'w1', [['steak', 1]])]);
    await fixture.whenStable();

    expect(text('.live')).toBe("En direct via WebSocket · à l'instant");
    expect(el.querySelectorAll('.feed li')).toHaveLength(3);
  });

  it("affiche l'erreur si l'historique ne se charge pas", async () => {
    await render('manager', () => Promise.reject(new HttpErrorResponse({status: 500})));

    expect(text('[role="alert"]')).toBe('Action refusée par le serveur.');
  });

  it('coupe le temps réel en quittant la page', async () => {
    await render();
    fixture.destroy();
    expect(realtime.teardown).toHaveBeenCalled();
  });
});
