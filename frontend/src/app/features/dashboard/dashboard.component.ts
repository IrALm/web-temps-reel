import {DatePipe, isPlatformBrowser} from '@angular/common';
import {Component, OnDestroy, OnInit, PLATFORM_ID, computed, effect, inject, signal} from '@angular/core';
import {Router} from '@angular/router';
import {AuthService} from '../../core/services/auth.service';
import {type MenuItemWithId, MenuApiService} from '../../core/services/menu-api.service';
import {type OrderWithId, OrdersApiService} from '../../core/services/orders-api.service';
import {REALTIME_MODES, RealtimeOrdersService} from '../../core/services/realtime-orders.service';
import {UsersApiService} from '../../core/services/users-api.service';
import {AppShellComponent} from '../../shared/app-shell/app-shell.component';
import {describeHttpError} from '../../shared/http-error';
import {ModeSelectorComponent} from '../../shared/mode-selector/mode-selector.component';
import {ORDER_STATUS_META} from '../../shared/order-status';
import {BarChartComponent, DonutChartComponent, HeatmapComponent, LineChartComponent, type LineSeries} from './charts';
import {
  CATEGORY_ORDER,
  PERIODS,
  type Period,
  computeStats,
  delta,
  euros,
  orderRevenue,
  periodRanges,
  startOfDay,
} from './dashboard-stats';

const CATEGORY_COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)'];

type Kpi = {label: string; value: string; delta: number | null; lowerIsBetter?: boolean; hint?: string};

/**
 * Tableau de bord du responsable, raconté comme un récit : chaque chapitre
 * répond à une question (combien ? quand ? quoi ? qui ?) par une phrase et un
 * graphique. Le service du jour arrive en temps réel par le mode choisi
 * (polling, long polling, SSE, WebSocket ou Socket.IO) ; l'historique sert
 * aux comparaisons.
 */
@Component({
  selector: 'app-dashboard',
  imports: [
    DatePipe,
    AppShellComponent,
    ModeSelectorComponent,
    LineChartComponent,
    BarChartComponent,
    DonutChartComponent,
    HeatmapComponent,
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css',
})
export class DashboardComponent implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  protected readonly realtime = inject(RealtimeOrdersService);
  private readonly ordersApi = inject(OrdersApiService);
  private readonly menuApi = inject(MenuApiService);
  private readonly usersApi = inject(UsersApiService);
  private readonly router = inject(Router);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly periods = PERIODS;
  protected readonly statusMeta = ORDER_STATUS_META;
  protected readonly period = signal<Period>('today');
  protected readonly now = signal(new Date());
  protected readonly menu = signal<MenuItemWithId[]>([]);
  private readonly names = signal<Record<string, string>>({});
  private readonly history = signal<OrderWithId[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  /** Catégorie choisie dans l'anneau : filtre le classement des plats. */
  protected readonly activeCategory = signal<string | null>(null);
  /** Dernier événement temps réel reçu (et compteur pour l'animation du point « en direct »). */
  protected readonly lastUpdate = signal<number | null>(null);
  protected readonly pulse = signal(0);
  private clock: ReturnType<typeof setInterval> | null = null;
  private loadedKey = '';
  private loadSeq = 0;

  protected readonly modeLabel = computed(
    () => REALTIME_MODES.find((m) => m.value === this.realtime.mode())?.label ?? '',
  );
  protected readonly ranges = computed(() => periodRanges(this.period(), this.now()));
  /** Service du jour, reçu en temps réel. */
  private readonly live = computed(() => {
    const today = startOfDay(this.now()).getTime();
    return this.realtime.orders().filter((o) => new Date(o.createdAt).getTime() >= today);
  });
  protected readonly stats = computed(() =>
    computeStats(this.period(), this.ranges(), [...this.history(), ...this.live()], this.menu()),
  );

  protected readonly kpis = computed<Kpi[]>(() => {
    const {totals: t, previous: p} = this.stats();
    return [
      {label: "Chiffre d'affaires", value: euros(t.revenue), delta: delta(t.revenue, p.revenue)},
      {label: 'Commandes', value: String(t.orders), delta: delta(t.orders, p.orders)},
      {label: 'Panier moyen', value: euros(t.avgTicket, 2), delta: delta(t.avgTicket, p.avgTicket)},
      {label: 'Articles vendus', value: String(t.itemsSold), delta: delta(t.itemsSold, p.itemsSold)},
      {
        label: "Jusqu'au service",
        value: t.avgServiceMin === null ? '—' : `${Math.round(t.avgServiceMin)} min`,
        delta: t.avgServiceMin !== null && p.avgServiceMin !== null ? delta(t.avgServiceMin, p.avgServiceMin) : null,
        lowerIsBetter: true,
        hint: 'Temps moyen entre la commande et le service',
      },
      {label: 'Annulées', value: String(t.cancelled), delta: delta(t.cancelled, p.cancelled), lowerIsBetter: true},
    ];
  });

  protected readonly euro = (n: number) => euros(n);
  protected readonly count = (n: number) => String(Math.round(n));
  protected readonly avg = (n: number) => n.toLocaleString('fr-FR', {maximumFractionDigits: 1});

  protected readonly timelineSeries = computed<LineSeries[]>(() => {
    const s = this.stats().timeline;
    const today = this.period() === 'today';
    return [
      {name: today ? "Aujourd'hui" : 'Cette période', values: s.current, color: 'var(--series-1)', area: true},
      {
        name: today ? this.ranges().prevLabel : 'Période précédente',
        values: s.previous,
        color: 'var(--line-strong)',
        dashed: true,
      },
    ];
  });

  protected readonly hourLabels = computed(() => this.stats().hourly.map((h) => h.label));
  protected readonly hourOrders = computed(() => this.stats().hourly.map((h) => h.orders));

  protected readonly peakIndex = computed(() => {
    const peak = this.stats().peakHour;
    return peak ? this.stats().hourly.findIndex((h) => h.hour === peak.hour) : null;
  });

  protected readonly categorySegments = computed(() =>
    this.stats().categories.map((c) => ({name: c.name, value: c.revenue, color: this.categoryColor(c.name)})),
  );

  protected readonly topDishes = computed(() => {
    const cat = this.activeCategory();
    const all = this.stats();
    // Le classement complet est recalculé pour la catégorie choisie.
    return cat ? this.topFor(cat) : all.top;
  });
  protected readonly topMax = computed(() => Math.max(1, ...this.topDishes().map((d) => d.qty)));

  protected readonly waiters = computed(() =>
    this.stats().waiters.map((w) => ({...w, name: this.names()[w.id] ?? 'Serveur'})),
  );
  protected readonly waiterMax = computed(() => Math.max(1, ...this.waiters().map((w) => w.revenue)));

  /** Cuisine en ce moment (toujours le service du jour, quelle que soit la période). */
  protected readonly pipeline = computed(() => {
    const live = this.live();
    const pending = live.filter((o) => o.status === 'pending').length;
    const prep = live.filter((o) => o.status === 'in_preparation').length;
    const ready = live.filter((o) => o.status === 'ready').length;
    return {pending, prep, ready, total: pending + prep + ready};
  });

  /** Fil des derniers événements, du plus récent au plus ancien. */
  protected readonly feed = computed(() => {
    const index = new Map(this.menu().map((m) => [m.id, m]));
    return [...this.live()]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 7)
      .map((o) => ({order: o, total: orderRevenue(o, index)}));
  });

  // ---- Récit : une phrase par chapitre, écrite à partir des chiffres.
  protected readonly story = computed(() => {
    const s = this.stats();
    const r = this.ranges();
    const t = s.totals;
    const d = delta(t.revenue, s.previous.revenue);
    const when =
      this.period() === 'today'
        ? "Aujourd'hui"
        : this.period() === '7d'
          ? 'Sur les 7 derniers jours'
          : 'Sur les 30 derniers jours';
    const trend =
      d === null
        ? ''
        : `, soit ${pct(d, true)} par rapport à ${r.prevLabel}${this.period() === 'today' ? ' à la même heure' : ''}`;
    const hero = t.orders
      ? `${when}, ${euros(t.revenue)} de chiffre d'affaires sur ${t.orders} commande${t.orders > 1 ? 's' : ''}${trend}.`
      : `${when}, pas encore de commande : le récit s'écrira au fil du service.`;

    let rhythm = '';
    if (this.period() === 'today') {
      const cur = lastValue(s.timeline.current);
      let hourIdx = s.timeline.current.length - 1;
      while (hourIdx >= 0 && s.timeline.current[hourIdx] === null) hourIdx--;
      const prevSame = hourIdx >= 0 ? (s.timeline.previous[hourIdx] ?? 0) : 0;
      const prevTotal = lastValue(s.timeline.previous);
      rhythm =
        cur === null
          ? 'La courbe démarre avec le premier ticket.'
          : `À cette heure, la caisse affiche ${euros(cur)}, contre ${euros(prevSame)} ${r.prevLabel} au même moment (${euros(prevTotal ?? 0)} sur toute la journée).`;
    } else if (s.bestDay) {
      rhythm = `Meilleure journée : ${s.bestDay.label}, avec ${euros(s.bestDay.revenue)}. Panier moyen : ${euros(t.avgTicket, 2)}.`;
    }

    const peak = s.peakHour;
    const rush = peak
      ? `C'est entre ${peak.hour} h et ${peak.hour + 1} h que tout se joue : ${orders(peak.orders)}, soit ${Math.round(peak.share * 100)} % de la période.`
      : 'Aucun coup de feu pour l’instant.';

    const cat = [...s.categories].sort((a, b) => b.revenue - a.revenue)[0];
    const star = s.top[0];
    const sales =
      cat && star
        ? `${cat.name} : ${Math.round(cat.share * 100)} % du chiffre d'affaires. La star : ${star.name}, commandé ${star.qty} fois.`
        : '';

    const p = this.pipeline();
    const service =
      t.avgServiceMin === null ? '' : ` Temps moyen jusqu'au service : ${Math.round(t.avgServiceMin)} min.`;
    const kitchen = p.total
      ? `En ce moment, ${p.pending + p.prep} commande${p.pending + p.prep > 1 ? 's' : ''} en cuisine et ${p.ready} prête${p.ready > 1 ? 's' : ''} au passe.${service}`
      : `La cuisine est à jour : rien en attente.${service}`;

    const w = this.waiters()[0];
    const team = w ? `${w.name} mène la salle avec ${euros(w.revenue)} sur ${orders(w.orders)}.` : '';
    return {hero, rhythm, rush, sales, kitchen, team};
  });

  constructor() {
    // Chaque événement temps réel fait « battre » le point « en direct ».
    let first = true;
    effect(() => {
      this.realtime.orders();
      if (first) {
        first = false;
        return;
      }
      this.lastUpdate.set(Date.now());
      this.pulse.update((n) => n + 1);
    });
    // Historique : rechargé seulement quand la période (ou le jour) change.
    effect(() => {
      const {fetch} = this.ranges();
      const key = `${this.period()}:${fetch.from.toISOString()}:${fetch.to.toISOString()}`;
      if (key !== this.loadedKey) {
        this.loadedKey = key;
        void this.loadHistory(fetch.from, fetch.to);
      }
    });
  }

  async ngOnInit(): Promise<void> {
    if (this.auth.user()?.role !== 'manager') {
      void this.router.navigateByUrl('/orders');
      return;
    }
    if (this.browser) this.clock = setInterval(() => this.now.set(new Date()), 5000);
    void this.realtime.setMode(this.realtime.mode());
    void this.usersApi
      .list()
      .then((users) => this.names.set(Object.fromEntries(users.map((u) => [u.id, u.name.split(' ')[0]]))))
      .catch(() => {});
    try {
      this.menu.set(await this.menuApi.list());
    } catch (e) {
      this.error.set(describeHttpError(e));
    }
  }

  ngOnDestroy(): void {
    if (this.clock) clearInterval(this.clock);
    this.realtime.teardown();
  }

  protected setPeriod(p: Period): void {
    this.period.set(p);
    this.activeCategory.set(null);
  }

  protected categoryColor(name: string): string {
    const i = CATEGORY_ORDER.indexOf(name);
    return i >= 0 ? CATEGORY_COLORS[i] : 'var(--line-strong)';
  }

  protected deltaText(k: Kpi): string {
    return k.delta === null ? '' : pct(k.delta, true);
  }

  /** Une hausse est bonne (ou mauvaise, pour un temps d'attente ou des annulations). */
  protected deltaTone(k: Kpi): 'up' | 'down' | 'flat' {
    if (k.delta === null || Math.abs(k.delta) < 0.005) return 'flat';
    return k.delta > 0 !== !!k.lowerIsBetter ? 'up' : 'down';
  }

  protected ago(ts: number | null): string {
    if (ts === null) return 'en attente du premier événement';
    const s = Math.max(0, Math.round((this.now().getTime() - ts) / 1000));
    return s < 10 ? "à l'instant" : s < 60 ? `il y a ${s} s` : `il y a ${Math.round(s / 60)} min`;
  }

  protected orderLabel(o: OrderWithId): string {
    return `${o.items.reduce((n, it) => n + it.quantity, 0)} art.`;
  }

  private topFor(category: string) {
    const all = [...this.history(), ...this.live()];
    const r = this.ranges().current;
    const index = new Map(this.menu().map((m) => [m.id, m]));
    const qty = new Map<string, {qty: number; revenue: number}>();
    for (const o of all) {
      const t = new Date(o.createdAt).getTime();
      if (o.status === 'cancelled' || t < r.from.getTime() || t >= r.to.getTime()) continue;
      for (const it of o.items) {
        const m = index.get(it.menuItemId);
        if (m?.category !== category) continue;
        const e = qty.get(it.menuItemId) ?? {qty: 0, revenue: 0};
        e.qty += it.quantity;
        e.revenue += m.price * it.quantity;
        qty.set(it.menuItemId, e);
      }
    }
    return [...qty]
      .map(([id, e]) => ({id, name: index.get(id)?.name ?? id, imageUrl: index.get(id)?.imageUrl, category, ...e}))
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 6);
  }

  private async loadHistory(from: Date, to: Date): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    try {
      const orders = await this.ordersApi.history(from, to);
      if (seq === this.loadSeq) {
        this.history.set(orders);
        this.error.set(null);
      }
    } catch (e) {
      if (seq === this.loadSeq) this.error.set(describeHttpError(e));
    } finally {
      if (seq === this.loadSeq) this.loading.set(false);
    }
  }
}

/** « 1 commande », « 3 commandes ». */
function orders(n: number): string {
  return `${n} commande${n > 1 ? 's' : ''}`;
}

function pct(d: number, signed = false): string {
  const v = Math.round(d * 100);
  return `${signed && v > 0 ? '+' : ''}${v} %`;
}

function lastValue(values: (number | null)[]): number | null {
  for (let i = values.length - 1; i >= 0; i--) if (values[i] !== null) return values[i];
  return null;
}
