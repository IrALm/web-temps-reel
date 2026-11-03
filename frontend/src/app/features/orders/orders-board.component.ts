import {DatePipe, DecimalPipe, NgTemplateOutlet, isPlatformBrowser} from '@angular/common';
import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {ActivatedRoute} from '@angular/router';
import type {OrderStatus} from '@resto/shared';
import {AuthService} from '../../core/services/auth.service';
import {type MenuItemWithId, MenuApiService} from '../../core/services/menu-api.service';
import {type OrderWithId, OrdersApiService} from '../../core/services/orders-api.service';
import {RealtimeOrdersService} from '../../core/services/realtime-orders.service';
import {UsersApiService} from '../../core/services/users-api.service';
import {DEFAULT_LATE_MIN, DEFAULT_WARN_MIN, RestaurantService} from '../../core/services/restaurant.service';
import {type AlertMode, alertWith, readAlertMode, saveAlertMode, speak, vibrate} from '../../shared/alerts';
import {AppShellComponent} from '../../shared/app-shell/app-shell.component';
import {describeHttpError} from '../../shared/http-error';
import {ModeSelectorComponent} from '../../shared/mode-selector/mode-selector.component';
import {ORDER_STATUS_META} from '../../shared/order-status';
import {OrderPhotoCarouselComponent} from '../../shared/order-photo-carousel/order-photo-carousel.component';
import {PerformancePanelComponent} from '../../shared/performance-panel/performance-panel.component';

/** Bornes du numéro de table, identiques au schéma serveur (orderSchema). */
const TABLE_MIN = 1;
const TABLE_MAX = 999;
/** Commandes servies affichées en cuisine (les plus récentes) : la liste ne grossit pas sans fin. */
const SERVED_SHOWN = 12;
const NOTICE_DURATION_MS = 6000;
const CANCEL_CONFIRM_MS = 4000;
/** Fenêtre affichée au serveur pour annuler un « servie » (le serveur accepte un peu plus). */
const UNDO_SERVED_MS = 30_000;
const READY_ALERT_KEY = 'rc-ready-alert';
/** Précisions proposées en un geste ; le serveur peut aussi en écrire une. */
const QUICK_CONSTRAINTS = [
  'sans oignon',
  'sans fromage',
  'sans gluten',
  'sans piment',
  'sauce à part',
  'saignant',
  'à point',
  'bien cuit',
];
/** Même limite que le schéma serveur (orderItemSchema.constraints). */
const MAX_CONSTRAINTS = 10;
const VOICE_KEY = 'rc-kds-voice';

type Notice = {kind: 'error' | 'success'; text: string};

const byOldest = (a: OrderWithId, b: OrderWithId) => a.createdAt.localeCompare(b.createdAt);
const byNewest = (a: OrderWithId, b: OrderWithId) => b.createdAt.localeCompare(a.createdAt);

@Component({
  selector: 'app-orders-board',
  imports: [
    FormsModule,
    DatePipe,
    DecimalPipe,
    NgTemplateOutlet,
    AppShellComponent,
    ModeSelectorComponent,
    OrderPhotoCarouselComponent,
    PerformancePanelComponent,
  ],
  templateUrl: './orders-board.component.html',
  styleUrl: './orders-board.component.css',
})
export class OrdersBoardComponent implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  protected readonly realtime = inject(RealtimeOrdersService);
  private readonly ordersApi = inject(OrdersApiService);
  private readonly menuApi = inject(MenuApiService);
  private readonly usersApi = inject(UsersApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly statusMeta = ORDER_STATUS_META;
  protected readonly tableMin = TABLE_MIN;
  protected readonly tableMax = TABLE_MAX;
  protected readonly restaurant = inject(RestaurantService);
  protected readonly quickConstraints = QUICK_CONSTRAINTS;
  protected readonly perfOpen = signal(false);
  protected readonly menu = signal<MenuItemWithId[]>([]);
  protected readonly notice = signal<Notice | null>(null);
  /** Commande dont l'annulation attend une confirmation (second clic). */
  protected readonly confirmingCancel = signal<string | null>(null);
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  private confirmTimer: ReturnType<typeof setTimeout> | null = null;
  private clockTimer: ReturnType<typeof setInterval> | null = null;

  /** Heure courante, rafraîchie chaque seconde (chronos de la cuisine, « il y a … »). */
  protected readonly now = signal(Date.now());
  private readonly waiterNames = signal<Record<string, string>>({});

  protected readonly role = computed(() => this.auth.user()?.role);
  protected readonly pageTitle = computed(() => {
    switch (this.role()) {
      case 'waiter':
        return 'Prise de commande';
      case 'cook':
        return 'Cuisine';
      default:
        return 'Tableau de commandes';
    }
  });

  private readonly mine = computed(() => {
    const me = this.auth.user()?.id;
    return this.realtime.orders().filter((o) => o.waiterId === me);
  });
  /** Prêtes au passe : à servir en priorité (la plus ancienne d'abord). */
  protected readonly myReady = computed(() => this.mine().filter((o) => o.status === 'ready').sort(byOldest));
  /** Encore en cuisine. */
  protected readonly myActive = computed(() =>
    this.mine()
      .filter((o) => o.status === 'pending' || o.status === 'in_preparation')
      .sort(byNewest),
  );
  /** Servies il y a moins de 30 s : le serveur peut encore annuler. */
  protected readonly myJustServed = computed(() =>
    this.mine()
      .filter((o) => o.status === 'served' && this.undoLeft(o) > 0)
      .sort(byNewest),
  );
  protected readonly myOrders = computed(() => [...this.myReady(), ...this.myActive()]);
  /** Alerte quand une de mes commandes devient prête : bip (défaut), voix ou rien. */
  protected readonly readyAlert = signal<AlertMode>('bip');
  protected readonly readyToast = signal<OrderWithId | null>(null);
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly knownStatus = new Map<string, string>();

  // Cuisine : la commande la plus ancienne en premier — c'est elle qu'on prépare d'abord.
  protected readonly todo = computed(() =>
    this.realtime.orders().filter((o) => o.status === 'pending').sort(byOldest),
  );
  protected readonly inProgress = computed(() =>
    this.realtime.orders().filter((o) => o.status === 'in_preparation').sort(byOldest),
  );
  protected readonly readyOrders = computed(() =>
    this.realtime.orders().filter((o) => o.status === 'ready').sort(byOldest),
  );
  private readonly served = computed(() =>
    this.realtime.orders().filter((o) => o.status === 'served').sort(byNewest),
  );
  protected readonly servedShown = computed(() => this.served().slice(0, SERVED_SHOWN));
  protected readonly hiddenServed = computed(() => Math.max(0, this.served().length - SERVED_SHOWN));

  /** Poste affiché sur cet écran cuisine (`tous` : tous les postes). */
  protected readonly station = signal<string>('tous');
  /** Colonnes de l'écran cuisine, filtrées sur le poste choisi. */
  protected readonly kdsColumns = computed(() => {
    const keep = (list: OrderWithId[]) => list.filter((o) => this.visibleItems(o).length > 0);
    return {
      todo: keep(this.todo()),
      inProgress: keep(this.inProgress()),
      ready: keep(this.readyOrders()),
      served: keep(this.servedShown()),
    };
  });

  /** Vue Responsable : une carte par table, en grille ; les commandes d'une
   * même table restent groupées à l'intérieur de sa carte. */
  protected readonly tableGroups = computed(() => {
    const groups = new Map<number, OrderWithId[]>();
    for (const order of this.realtime.orders()) {
      const list = groups.get(order.tableNumber);
      if (list) {
        list.push(order);
      } else {
        groups.set(order.tableNumber, [order]);
      }
    }
    return [...groups.entries()]
      .map(([tableNumber, orders]) => ({tableNumber, orders: orders.sort(byNewest)}))
      .sort((a, b) => a.tableNumber - b.tableNumber);
  });
  protected readonly countActive = computed(
    () =>
      this.realtime
        .orders()
        .filter((o) => o.status === 'pending' || o.status === 'in_preparation' || o.status === 'ready').length,
  );
  protected readonly countServed = computed(() => this.served().length);
  protected readonly countCancelled = computed(
    () => this.realtime.orders().filter((o) => o.status === 'cancelled').length,
  );

  // ------------------------------------------------ Prise de commande (serveur)
  // `<input type="number">` + ngModel lie une valeur numérique (ou `null`
  // si vide), jamais une string — contrairement à un input texte classique.
  protected table: number | null = null;
  private readonly quantities = signal<Record<string, number>>({});
  private readonly constraintLists = signal<Record<string, string[]>>({});
  protected readonly submitting = signal(false);
  /** Mobile : onglet affiché (prise de commande ou suivi). */
  protected readonly waiterTab = signal<'order' | 'track'>('order');
  protected readonly category = signal<string>('Tout');
  protected readonly categories = computed(() => [
    'Tout',
    ...new Set(this.menu().map((m) => m.category)),
  ]);
  protected readonly visibleMenu = computed(() =>
    this.category() === 'Tout' ? this.menu() : this.menu().filter((m) => m.category === this.category()),
  );

  protected readonly formTotal = computed(() => {
    const q = this.quantities();
    return this.menu().reduce((sum, m) => sum + (q[m.id] ?? 0) * m.price, 0);
  });
  protected readonly formItemCount = computed(() =>
    Object.values(this.quantities()).reduce((sum, n) => sum + n, 0),
  );

  // Feuille « Précision »
  protected readonly sheetItem = signal<MenuItemWithId | null>(null);
  protected readonly sheetDraft = signal<string[]>([]);
  protected sheetFree = '';
  private sheetOpener: HTMLElement | null = null;
  private readonly sheetFirst = viewChild<ElementRef<HTMLElement>>('sheetFirst');

  // ------------------------------------------------ Écran cuisine
  private readonly kds = viewChild<ElementRef<HTMLElement>>('kds');
  protected readonly voiceOn = signal(false);
  protected readonly liveMessage = signal('');
  private readonly announced = new Set<string>();
  /** Les commandes déjà là au chargement (premières secondes) ne sont pas annoncées.
   * Basé sur l'heure locale de réception, pas sur `createdAt` : insensible au
   * décalage d'horloge entre le serveur et la tablette. */
  private readonly openedAt = Date.now();
  private static readonly ANNOUNCE_GRACE_MS = 4000;

  constructor() {
    // Annonce des nouvelles commandes en cuisine (texte pour les lecteurs
    // d'écran, et voix si l'équipe l'a activée).
    effect(() => {
      const todo = this.todo();
      if (this.role() !== 'cook') return;
      for (const order of todo) {
        if (this.announced.has(order.id) || this.visibleItems(order).length === 0) continue;
        this.announced.add(order.id);
        if (Date.now() - this.openedAt < OrdersBoardComponent.ANNOUNCE_GRACE_MS) continue;
        this.liveMessage.set(`Nouvelle commande, table ${order.tableNumber}`);
        if (this.voiceOn()) this.speak(this.describeForVoice(order));
      }
    });
    // Une de mes commandes devient prête : bannière, son et vibration.
    effect(() => {
      const mine = this.mine();
      if (this.role() !== 'waiter') return;
      for (const o of mine) {
        const before = this.knownStatus.get(o.id);
        this.knownStatus.set(o.id, o.status);
        if (before && before !== 'ready' && before !== 'served' && o.status === 'ready') this.notifyReady(o);
      }
    });
    // Focus dans la feuille de précision à son ouverture.
    effect(() => {
      if (this.sheetItem()) queueMicrotask(() => this.sheetFirst()?.nativeElement.focus());
    });
  }

  async ngOnInit(): Promise<void> {
    // Arrivée depuis la salle 3D (« Nouvelle commande ») : table pré-remplie.
    const table = Number(this.route.snapshot.queryParamMap.get('table'));
    if (Number.isInteger(table) && table >= TABLE_MIN && table <= TABLE_MAX) {
      this.table = table;
    }
    if (this.browser) {
      this.perfOpen.set(false);
      this.clockTimer = setInterval(() => this.now.set(Date.now()), 1000);
      try {
        this.voiceOn.set(localStorage.getItem(VOICE_KEY) === '1');
      } catch {
        /* stockage indisponible */
      }
      this.readyAlert.set(readAlertMode(READY_ALERT_KEY, 'bip'));
    }
    void this.restaurant.load().catch(() => {});
    void this.realtime.setMode(this.realtime.mode());
    void this.usersApi
      .list()
      .then((users) => this.waiterNames.set(Object.fromEntries(users.map((u) => [u.id, u.name]))))
      .catch(() => {});
    this.menu.set(await this.menuApi.list());
  }

  ngOnDestroy(): void {
    this.realtime.teardown();
    this.clearTimers();
    if (this.browser) window.speechSynthesis?.cancel();
  }

  protected menuItemName(id: string): string {
    return this.menu().find((m) => m.id === id)?.name ?? id;
  }

  protected waiterName(id: string): string {
    return this.waiterNames()[id]?.split(' ')[0] ?? '';
  }

  /** Heure seule pour une commande du jour, date + heure sinon (l'heure seule serait trompeuse). */
  protected timeFormat(order: OrderWithId): string {
    return new Date(order.createdAt).toDateString() === new Date().toDateString() ? 'HH:mm' : 'dd/MM HH:mm';
  }

  protected orderTotal(order: OrderWithId): number {
    return order.items.reduce(
      (sum, it) => sum + it.quantity * (this.menu().find((m) => m.id === it.menuItemId)?.price ?? 0),
      0,
    );
  }

  /** Libellé et couleurs du statut (typé : utilisable depuis un ng-template). */
  protected meta(order: OrderWithId) {
    return ORDER_STATUS_META[order.status];
  }

  protected itemCount(order: OrderWithId): number {
    return order.items.reduce((sum, it) => sum + it.quantity, 0);
  }

  /** Contraintes ("sans oignon"...) de tous les plats d'une commande, à plat
   * — préfixées par le nom du plat seulement s'il y en a plusieurs, pour
   * rester lisible dans un badge dédié plutôt que noyées dans le résumé. */
  protected orderConstraints(order: OrderWithId): string[] {
    const multipleItems = order.items.length > 1;
    return order.items.flatMap((it) =>
      it.constraints.map((c) => (multipleItems ? `${this.menuItemName(it.menuItemId)} : ${c}` : c)),
    );
  }

  // ------------------------------------------------ Chronos
  protected elapsedMs(order: OrderWithId): number {
    return Math.max(0, this.now() - new Date(order.createdAt).getTime());
  }

  protected clock(ms: number): string {
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    return m >= 100 ? `${m} min` : `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  /** Poste d'un plat (null si le plat n'en a pas). */
  protected stationOf(menuItemId: string): string | null {
    return this.menu().find((m) => m.id === menuItemId)?.stationId ?? null;
  }

  /** Lignes de la commande que prépare le poste affiché. */
  protected visibleItems(order: OrderWithId): OrderWithId['items'] {
    const st = this.station();
    return st === 'tous' ? order.items : order.items.filter((it) => this.stationOf(it.menuItemId) === st);
  }

  /** Seuils d'une commande : ceux du poste affiché, ou du poste le plus rapide qu'elle touche. */
  protected thresholds(order: OrderWithId): [number, number] {
    const ids = this.station() === 'tous' ? order.items.map((it) => this.stationOf(it.menuItemId)) : [this.station()];
    const found = ids.map((id) => this.restaurant.station(id)).filter((s) => !!s);
    if (!found.length) return [DEFAULT_WARN_MIN, DEFAULT_LATE_MIN];
    return [Math.min(...found.map((s) => s.warnMinutes)), Math.min(...found.map((s) => s.lateMinutes))];
  }

  protected age(order: OrderWithId): '' | 'warn' | 'late' {
    if (order.status !== 'pending' && order.status !== 'in_preparation') return '';
    const min = this.elapsedMs(order) / 60000;
    const [warn, late] = this.thresholds(order);
    return min >= late ? 'late' : min >= warn ? 'warn' : '';
  }

  /** Légende : seuils du poste affiché, ou de chaque poste. */
  protected readonly legend = computed(() => {
    const st = this.station();
    const list = this.restaurant.stations();
    if (st !== 'tous') {
      const s = list.find((x) => x.id === st);
      return s ? [`${s.name} : attention après ${s.warnMinutes} min, retard après ${s.lateMinutes} min`] : [];
    }
    return list.map((s) => `${s.name} ${s.warnMinutes}/${s.lateMinutes} min`);
  });

  /** Secondes restantes pour annuler un « servie ». */
  protected undoLeft(order: OrderWithId): number {
    const left = UNDO_SERVED_MS - (this.now() - new Date(order.updatedAt).getTime());
    return Math.max(0, Math.ceil(left / 1000));
  }

  protected minutesAgo(order: OrderWithId): string {
    const m = Math.floor(this.elapsedMs(order) / 60000);
    return m < 1 ? "à l'instant" : `il y a ${m} min`;
  }

  /** Étape de suivi côté serveur : 1 envoyée, 2 en cuisine, 3 prête, 4 servie. */
  protected step(order: OrderWithId): number {
    return {pending: 1, in_preparation: 2, ready: 3, served: 4, cancelled: 0}[order.status];
  }

  protected setReadyAlert(mode: AlertMode): void {
    this.readyAlert.set(mode);
    saveAlertMode(READY_ALERT_KEY, mode);
    // Premier geste : le navigateur autorise le son à partir de maintenant.
    alertWith(mode, 'Alertes vocales activées.');
  }

  private notifyReady(order: OrderWithId): void {
    this.readyToast.set(order);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.readyToast.set(null), 8000);
    alertWith(this.readyAlert(), `Table ${order.tableNumber}, prête au passe.`);
    vibrate();
  }

  // ------------------------------------------------ Panier
  protected qty(id: string): number {
    return this.quantities()[id] ?? 0;
  }

  protected incQty(id: string): void {
    this.quantities.update((q) => ({...q, [id]: Math.min(99, (q[id] ?? 0) + 1)}));
  }

  protected decQty(id: string): void {
    this.quantities.update((q) => ({...q, [id]: Math.max(0, (q[id] ?? 0) - 1)}));
  }

  protected constraintsFor(id: string): string[] {
    return this.constraintLists()[id] ?? [];
  }

  protected openSheet(item: MenuItemWithId, event: Event): void {
    this.sheetOpener = event.currentTarget as HTMLElement;
    const current = this.constraintsFor(item.id);
    this.sheetDraft.set(current.filter((c) => QUICK_CONSTRAINTS.includes(c)));
    this.sheetFree = current.filter((c) => !QUICK_CONSTRAINTS.includes(c)).join(', ');
    this.sheetItem.set(item);
  }

  protected toggleQuick(c: string): void {
    this.sheetDraft.update((d) => (d.includes(c) ? d.filter((x) => x !== c) : [...d, c]));
  }

  protected closeSheet(save: boolean): void {
    const item = this.sheetItem();
    if (!item) return;
    if (save) {
      const free = this.sheetFree.trim().slice(0, 200);
      const list = [...this.sheetDraft(), ...(free ? [free] : [])].slice(0, MAX_CONSTRAINTS);
      this.constraintLists.update((c) => ({...c, [item.id]: list}));
    }
    this.sheetItem.set(null);
    this.sheetOpener?.focus();
    this.sheetOpener = null;
  }

  protected async submitOrder(): Promise<void> {
    const items = this.menu()
      .map((m) => ({
        menuItemId: m.id,
        quantity: this.qty(m.id),
        constraints: this.constraintsFor(m.id),
      }))
      .filter((i) => i.quantity > 0);

    // Vérifications locales : un message clair plutôt qu'un aller-retour serveur.
    const table = this.table;
    if (table === null || !Number.isInteger(table) || table < TABLE_MIN || table > TABLE_MAX) {
      this.showNotice('error', `Indiquez un numéro de table entre ${TABLE_MIN} et ${TABLE_MAX}.`);
      return;
    }
    if (items.length === 0) {
      this.showNotice('error', 'Ajoutez au moins un plat avec le bouton +.');
      return;
    }

    this.submitting.set(true);
    const ok = await this.runAction(() => this.ordersApi.create({tableNumber: table, items}));
    this.submitting.set(false);
    if (ok) {
      this.table = null;
      this.quantities.set({});
      this.constraintLists.set({});
      this.showNotice('success', `Commande envoyée en cuisine pour la table ${table}.`);
    }
  }

  protected async advance(order: OrderWithId, next: OrderStatus): Promise<void> {
    await this.runAction(() => this.ordersApi.updateStatus(order.id, order.status, next));
  }

  /** Premier clic : demande de confirmation ; second clic (dans les 4 s) : annulation. */
  protected async cancel(order: OrderWithId): Promise<void> {
    if (this.confirmingCancel() !== order.id) {
      this.confirmingCancel.set(order.id);
      if (this.confirmTimer) clearTimeout(this.confirmTimer);
      this.confirmTimer = setTimeout(() => this.confirmingCancel.set(null), CANCEL_CONFIRM_MS);
      return;
    }
    this.confirmingCancel.set(null);
    const ok = await this.runAction(() =>
      this.ordersApi.updateStatus(order.id, order.status, 'cancelled'),
    );
    if (ok) {
      this.showNotice('success', `Commande de la table ${order.tableNumber} annulée.`);
    }
  }

  // ------------------------------------------------ Écran cuisine : voix, plein écran
  protected toggleVoice(): void {
    const on = !this.voiceOn();
    this.voiceOn.set(on);
    try {
      localStorage.setItem(VOICE_KEY, on ? '1' : '0');
    } catch {
      /* ignoré */
    }
    // Le navigateur n'autorise le son qu'après un geste : on l'amorce ici.
    if (on) this.speak('Annonces vocales activées.');
  }

  protected toggleFullscreen(): void {
    const el = this.kds()?.nativeElement;
    if (!el || !this.browser) return;
    const done = document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen();
    done?.catch(() => {});
  }

  private describeForVoice(order: OrderWithId): string {
    const items = this.visibleItems(order)
      .map((it) => {
        const extra = it.constraints.length ? `, ${it.constraints.join(', ')}` : '';
        return `${it.quantity} ${this.menuItemName(it.menuItemId)}${extra}`;
      })
      .join(' ; ');
    return `Nouvelle commande, table ${order.tableNumber}. ${items}.`;
  }

  private speak(text: string): void {
    if (this.browser) speak(text);
  }

  protected dismissNotice(): void {
    this.notice.set(null);
  }

  private async runAction(fn: () => Promise<unknown>): Promise<boolean> {
    this.notice.set(null);
    try {
      await fn();
      return true;
    } catch (error) {
      this.showNotice('error', describeHttpError(error));
      return false;
    }
  }

  /** Bandeau qui disparaît de lui-même après quelques secondes. */
  private showNotice(kind: Notice['kind'], text: string): void {
    this.notice.set({kind, text});
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.notice.set(null), NOTICE_DURATION_MS);
  }

  private clearTimers(): void {
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    if (this.confirmTimer) clearTimeout(this.confirmTimer);
    if (this.clockTimer) clearInterval(this.clockTimer);
    if (this.toastTimer) clearTimeout(this.toastTimer);
  }
}
