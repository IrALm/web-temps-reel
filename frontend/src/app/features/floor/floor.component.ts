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
import type {Subscription} from 'rxjs';
import type {RestaurantTable} from '@resto/shared';
import {AuthService} from '../../core/services/auth.service';
import {FloorStateService} from '../../core/services/floor-state.service';
import {ThemeService} from '../../core/services/theme.service';
import {AppShellComponent} from '../../shared/app-shell/app-shell.component';
import {type MenuItemWithId, MenuApiService} from '../../core/services/menu-api.service';
import type {OrderWithId} from '../../core/services/orders-api.service';
import {UsersApiService} from '../../core/services/users-api.service';
import type {FloorScene, TableVisual} from './floor-scene';
import {TablePanelComponent, ZONE_LABELS} from './table-panel.component';

const ACTIVE = new Set(['pending', 'in_preparation']);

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

  private readonly host = viewChild.required<ElementRef<HTMLElement>>('sceneHost');
  private scene: FloorScene | null = null;
  private eventsSub: Subscription | null = null;

  protected readonly statusLabels = TABLE_STATUS_LABELS;
  protected readonly selected = signal<number | null>(null);
  protected readonly menu = signal<MenuItemWithId[]>([]);
  protected readonly waiterNames = signal<Partial<Record<string, string>>>({});
  protected readonly webglError = signal(false);
  protected readonly sceneReady = signal(false);
  /** Zone cadrée par la caméra (`null` : toute la salle). */
  protected readonly activeZone = signal<string | null>(null);
  protected readonly zoneLabels = ZONE_LABELS;
  /** Zones présentes dans le plan, dans l'ordre de la configuration. */
  protected readonly zones = computed(() => [...new Set(this.state.tables().map((t) => t.zone))]);
  /** Tables listées sous la scène, groupées par zone. */
  protected readonly tableGroups = computed(() =>
    this.zones().map((z) => ({
      zone: z,
      tables: this.state
        .tables()
        .filter((t) => t.zone === z)
        .sort((a, b) => a.number - b.number),
    })),
  );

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

  constructor() {
    this.state.connect();
    void this.menuApi.list().then((m) => this.menu.set(m));
    void this.usersApi
      .list()
      .then((users) => this.waiterNames.set(Object.fromEntries(users.map((u) => [u.id, u.name]))));

    afterNextRender(() => void this.initScene());

    // La scène suit l'état (création des tables, couleurs, convives…).
    effect(() => {
      const visuals = this.visuals();
      if (this.sceneReady()) this.scene?.update(visuals);
    });
    effect(() => {
      const selected = this.selected();
      if (this.sceneReady()) this.scene?.select(selected);
    });
    effect(() => {
      const dark = this.theme.isDark();
      if (this.sceneReady()) this.scene?.setTheme(dark);
    });
  }

  ngOnDestroy(): void {
    this.eventsSub?.unsubscribe();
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
    this.eventsSub = this.state.events.subscribe((event) => {
      if (event.kind !== 'order') return;
      // Nouvelle commande : un serveur va la prendre à table ; commande servie : il l'apporte.
      if (event.status === 'pending') this.scene?.sendWaiter(event.table, 'take-order');
      if (event.status === 'served') this.scene?.sendWaiter(event.table, 'deliver');
    });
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
