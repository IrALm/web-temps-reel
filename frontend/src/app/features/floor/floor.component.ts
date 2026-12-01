import {isPlatformBrowser} from '@angular/common';
import {
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  PLATFORM_ID,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import type {RestaurantTable} from '@resto/shared';
import {AuthService} from '../../core/services/auth.service';
import {FloorStateService} from '../../core/services/floor-state.service';
import {ThemeService} from '../../core/services/theme.service';
import {RestaurantService} from '../../core/services/restaurant.service';
import {type AlertMode, alertWith, readAlertMode, saveAlertMode} from '../../shared/alerts';
import {AppShellComponent} from '../../shared/app-shell/app-shell.component';
import {type MenuItemWithId, MenuApiService} from '../../core/services/menu-api.service';
import type {OrderWithId} from '../../core/services/orders-api.service';
import {UsersApiService} from '../../core/services/users-api.service';
import type {FloorScene, OrderVisual, TableVisual} from './floor-scene';
import {TablePanelComponent, ZONE_LABELS} from './table-panel.component';

const ACTIVE = new Set(['pending', 'in_preparation', 'ready']);
const SALLE_ALERT_KEY = 'rc-salle-alert';

export const TABLE_STATUS_LABELS: Record<RestaurantTable['status'], string> = {
  free: 'Libre',
  occupied: 'Occupée',
  reserved: 'Réservée',
};

/**
 * Commandes rattachées à l'occupation en cours d'une table : celles passées
 * depuis l'installation des clients, plus toute commande encore active (même
 * passée avant, pour ne jamais masquer un travail en cours).
 */
export function ordersOfTable(table: RestaurantTable, orders: OrderWithId[]): OrderWithId[] {
  const since = table.occupiedSince?.getTime() ?? Number.POSITIVE_INFINITY;
  return orders
    .filter((o) => o.tableNumber === table.number && (ACTIVE.has(o.status) || new Date(o.createdAt).getTime() >= since))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Jumeau numérique de la salle : scène 3D (Three.js, chargée seulement sur
 * cette page) synchronisée en temps réel avec les tables et les commandes.
 */
@Component({
  selector: 'app-floor',
  imports: [AppShellComponent, TablePanelComponent],
  templateUrl: './floor.component.html',
  styleUrl: './floor.component.css',
})
export class FloorComponent implements OnDestroy {
  protected readonly auth = inject(AuthService);
  protected readonly state = inject(FloorStateService);
  private readonly menuApi = inject(MenuApiService);
  private readonly usersApi = inject(UsersApiService);
  private readonly zone = inject(NgZone);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly theme = inject(ThemeService);
  protected readonly restaurant = inject(RestaurantService);

  private readonly host = viewChild.required<ElementRef<HTMLElement>>('sceneHost');
  private scene: FloorScene | null = null;

  protected readonly statusLabels = TABLE_STATUS_LABELS;
  protected readonly selected = signal<number | null>(null);
  protected readonly menu = signal<MenuItemWithId[]>([]);
  protected readonly waiterNames = signal<Partial<Record<string, string>>>({});
  protected readonly webglError = signal(false);
  protected readonly sceneReady = signal(false);
  /** Zone cadrée par la caméra (`null` : toute la salle). */
  protected readonly activeZone = signal<string | null>(null);
  protected readonly zoneLabels = ZONE_LABELS;
  /** Niveau de chaque zone (d'après la configuration du restaurant). */
  private readonly levelOfZone = computed(() => {
    const map = new Map<string, string>();
    for (const l of this.restaurant.levels()) for (const z of l.zones) map.set(z.key, l.id);
    return map;
  });
  protected readonly levels = computed(() => this.restaurant.levels());
  private readonly chosenLevel = signal<string | null>(null);
  /** Niveau affiché : celui choisi, sinon le premier (rez-de-chaussée). */
  protected readonly level = computed(() => this.chosenLevel() ?? this.levels()[0]?.id ?? null);
  protected readonly currentLevel = computed(() => this.levels().find((l) => l.id === this.level()) ?? null);
  /** Vue éclatée : tous les niveaux empilés, en lecture seule. */
  protected readonly exploded = signal(false);

  protected tableLevel(t: RestaurantTable): string | null {
    return this.levelOfZone().get(t.zone) ?? null;
  }

  /** Zones du niveau affiché (ou toutes les zones si le restaurant n'a pas de plan par niveaux). */
  protected readonly zones = computed(() => {
    const lvl = this.currentLevel();
    return lvl ? lvl.zones.map((z) => z.key) : [...new Set(this.state.tables().map((t) => t.zone))];
  });
  protected zoneLabel(key: string): string {
    for (const l of this.levels()) {
      const z = l.zones.find((x) => x.key === key);
      if (z) return z.label;
    }
    return this.zoneLabels[key] ?? key;
  }
  /** Tables listées sous la scène, groupées par zone du niveau affiché. */
  protected readonly tableGroups = computed(() =>
    this.zones().map((z) => ({
      zone: z,
      tables: this.state
        .tables()
        .filter((t) => t.zone === z)
        .sort((a, b) => a.number - b.number),
    })),
  );
  /** Tables dont une commande est prête au passe. */
  protected readonly readyTables = computed(
    () =>
      new Set(
        this.state
          .orders()
          .filter((o) => o.status === 'ready')
          .map((o) => o.tableNumber),
      ),
  );
  /** Résumé par niveau pour le sélecteur et la vue éclatée. */
  protected readonly levelSummaries = computed(() =>
    this.levels().map((l) => {
      const keys = new Set(l.zones.map((z) => z.key));
      const tables = this.state.tables().filter((t) => keys.has(t.zone));
      return {
        ...l,
        tables,
        occupied: tables.filter((t) => t.status === 'occupied').length,
        ready: tables.some((t) => this.readyTables().has(t.number)),
      };
    }),
  );

  // Annonce « commande prête » en salle, si personne ne l'a servie après le délai.
  protected readonly salleAlert = signal<AlertMode>('voix');
  protected readonly salleBanner = signal<string | null>(null);
  private readonly announceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private bannerTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly selectedTable = computed(
    () => this.state.tables().find((t) => t.number === this.selected()) ?? null,
  );
  protected readonly selectedOrders = computed(() => {
    const table = this.selectedTable();
    return table ? ordersOfTable(table, this.state.orders()) : [];
  });

  protected readonly stats = computed(() => {
    const tables = this.state.tables();
    const orders = this.state.orders();
    const occupied = tables.filter((t) => t.status === 'occupied');
    return {
      total: tables.length,
      occupied: occupied.length,
      free: tables.filter((t) => t.status === 'free').length,
      reserved: tables.filter((t) => t.status === 'reserved').length,
      guests: occupied.reduce((sum, t) => sum + t.guests, 0),
      seats: tables.reduce((sum, t) => sum + t.capacity, 0),
      activeOrders: orders.filter((o) => ACTIVE.has(o.status)).length,
    };
  });

  /** Ce que la scène doit afficher pour chaque table. */
  private readonly visuals = computed<TableVisual[]>(() => {
    const orders = this.state.orders();
    return this.state.tables().map((t) => ({
      number: t.number,
      capacity: t.capacity,
      zone: t.zone,
      level: this.levelOfZone().get(t.zone) ?? '',
      shape: t.shape,
      x: t.x,
      z: t.z,
      rotation: t.rotation,
      status: t.status,
      guests: t.guests,
      reservationTime: t.reservationTime,
      activeOrders: orders.filter((o) => o.tableNumber === t.number && ACTIVE.has(o.status)).length,
    }));
  });

  /**
   * Commandes de l'occupation en cours de chaque table, avec le poste de
   * chaque plat : la scène en déduit tickets, cuisiniers actifs, assiettes
   * sur la passe et trajets des serveurs.
   */
  private readonly orderVisuals = computed<OrderVisual[]>(() => {
    const stationOf = new Map(this.menu().map((m) => [m.id, m.stationId ?? '']));
    const orders = this.state.orders();
    return this.state.tables().flatMap((t) =>
      ordersOfTable(t, orders).map((o) => ({
        id: o.id,
        table: o.tableNumber,
        status: o.status,
        stations: o.items.map((i) => stationOf.get(i.menuItemId) ?? ''),
      })),
    );
  });

  constructor() {
    this.state.connect();
    void this.menuApi.list().then((m) => this.menu.set(m));
    void this.usersApi
      .list()
      .then((users) => this.waiterNames.set(Object.fromEntries(users.map((u) => [u.id, u.name]))));

    afterNextRender(() => void this.initScene());

    // La scène suit l'état : tables d'abord (clients), puis commandes (serveurs,
    // cuisine). Rien avant le premier chargement complet, pour que l'état
    // initial s'affiche tel quel au lieu d'être joué comme une rafale d'événements.
    effect(() => {
      const visuals = this.visuals();
      const orders = this.orderVisuals();
      if (!this.sceneReady() || !this.state.loaded()) return;
      this.scene?.update(visuals);
      this.scene?.setOrders(orders);
    });
    effect(() => {
      const stations = this.restaurant.stations();
      if (this.sceneReady()) this.scene?.setStations(stations);
    });
    effect(() => {
      const selected = this.selected();
      if (this.sceneReady()) this.scene?.select(selected);
    });
    effect(() => {
      const dark = this.theme.isDark();
      if (this.sceneReady()) this.scene?.setTheme(dark);
    });
    effect(() => {
      const lvl = this.currentLevel();
      if (this.sceneReady() && lvl) this.scene?.setLevel(lvl.id, lvl.style);
    });
    void this.restaurant.load().catch(() => {});
    if (isPlatformBrowser(this.platformId)) this.salleAlert.set(readAlertMode(SALLE_ALERT_KEY, 'voix'));
    // Commandes prêtes : une minuterie par commande ; annonce si elle l'est encore à l'échéance.
    effect(() => {
      const ready = this.state.orders().filter((o) => o.status === 'ready');
      const delay = (this.restaurant.config()?.salleAnnounceDelaySec ?? 60) * 1000;
      const ids = new Set(ready.map((o) => o.id));
      for (const [id, timer] of this.announceTimers) {
        if (!ids.has(id)) {
          clearTimeout(timer);
          this.announceTimers.delete(id);
        }
      }
      if (!isPlatformBrowser(this.platformId)) return;
      for (const o of ready) {
        if (this.announceTimers.has(o.id)) continue;
        const elapsed = Date.now() - new Date(o.updatedAt).getTime();
        this.announceTimers.set(
          o.id,
          setTimeout(() => this.announceReady(o.tableNumber, delay > 0), Math.max(0, delay - elapsed)),
        );
      }
    });
  }

  ngOnDestroy(): void {
    for (const timer of this.announceTimers.values()) clearTimeout(timer);
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    this.scene?.dispose();
    this.scene = null;
    this.state.disconnect();
  }

  protected select(table: number | null): void {
    this.selected.set(table === this.selected() ? null : table);
  }

  protected resetView(): void {
    this.selected.set(null);
    this.activeZone.set(null);
    this.scene?.resetView();
  }

  protected selectZone(zone: string | null): void {
    this.selected.set(null);
    this.activeZone.set(zone);
    this.scene?.focusZone(zone);
  }

  /** Depuis la liste : sélectionne la table et cadre sa zone. */
  protected pickFromList(t: RestaurantTable): void {
    this.activeZone.set(t.zone);
    this.select(t.number);
  }

  protected selectLevel(id: string): void {
    this.exploded.set(false);
    this.activeZone.set(null);
    this.selected.set(null);
    this.chosenLevel.set(id);
  }

  protected setSalleAlert(mode: AlertMode): void {
    this.salleAlert.set(mode);
    saveAlertMode(SALLE_ALERT_KEY, mode);
    alertWith(mode, 'Annonces en salle activées.');
  }

  private announceReady(table: number, late: boolean): void {
    const text = `Table ${table} prête au passe${late ? ', toujours pas servie' : ''}`;
    this.salleBanner.set(text);
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => this.salleBanner.set(null), 10_000);
    alertWith(this.salleAlert(), `${text}.`);
  }

  /** Position d'une table sur le mini-plan de la vue éclatée (pourcentages). */
  protected miniPos(t: RestaurantTable): {left: string; top: string} {
    return {left: `${((t.x + 11) / 22) * 100}%`, top: `${((t.z + 8) / 16) * 100}%`};
  }

  protected hasActiveOrders(t: RestaurantTable): boolean {
    return this.state.orders().some((o) => o.tableNumber === t.number && ACTIVE.has(o.status));
  }

  protected guestsLabel(t: RestaurantTable): string {
    return t.status === 'occupied' ? `${t.guests}/${t.capacity}` : `${t.capacity} pl.`;
  }

  /** Three.js est chargé à la demande : le reste de l'application n'en paie pas le poids. */
  private async initScene(): Promise<void> {
    if (!isPlatformBrowser(this.platformId)) return;
    if (!webglAvailable()) {
      this.webglError.set(true);
      return;
    }
    const {FloorScene} = await import('./floor-scene');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // La boucle de rendu tourne hors d'Angular : 60 images/s sans déclencher
    // de détection de changement ; seule la sélection revient dans la zone.
    this.zone.runOutsideAngular(() => {
      this.scene = new FloorScene(this.host().nativeElement, {
        reducedMotion,
        dark: this.theme.isDark(),
        onSelect: (table) => this.zone.run(() => this.select(table)),
      });
    });
    this.sceneReady.set(true);
  }
}

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}
