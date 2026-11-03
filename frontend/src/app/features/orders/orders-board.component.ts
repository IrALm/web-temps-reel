import {DatePipe, DecimalPipe} from '@angular/common';
import {Component, OnDestroy, OnInit, computed, inject, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import type {OrderStatus} from '@resto/shared';
import {AuthService} from '../../core/services/auth.service';
import {type MenuItemWithId, MenuApiService} from '../../core/services/menu-api.service';
import {type OrderWithId, OrdersApiService} from '../../core/services/orders-api.service';
import {RealtimeOrdersService} from '../../core/services/realtime-orders.service';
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

type Notice = {kind: 'error' | 'success'; text: string};

const byOldest = (a: OrderWithId, b: OrderWithId) => a.createdAt.localeCompare(b.createdAt);
const byNewest = (a: OrderWithId, b: OrderWithId) => b.createdAt.localeCompare(a.createdAt);

@Component({
  selector: 'app-orders-board',
  imports: [
    FormsModule,
    RouterLink,
    DatePipe,
    DecimalPipe,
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
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly statusMeta = ORDER_STATUS_META;
  protected readonly tableMin = TABLE_MIN;
  protected readonly tableMax = TABLE_MAX;
  protected readonly perfOpen = signal(
    typeof window === 'undefined' || window.innerWidth > 860,
  );
  protected readonly menu = signal<MenuItemWithId[]>([]);
  protected readonly notice = signal<Notice | null>(null);
  /** Commande dont l'annulation attend une confirmation (second clic). */
  protected readonly confirmingCancel = signal<string | null>(null);
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  private confirmTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly role = computed(() => this.auth.user()?.role);
  protected readonly roleLabel = computed(() => {
    switch (this.role()) {
      case 'manager':
        return 'Responsable';
      case 'waiter':
        return 'Serveur';
      case 'cook':
        return 'Cuisine';
      default:
        return '';
    }
  });

  /** Commandes du serveur encore actives (servies et annulées exclues). */
  protected readonly myOrders = computed(() => {
    const me = this.auth.user()?.id;
    return this.realtime
      .orders()
      .filter((o) => o.waiterId === me && (o.status === 'pending' || o.status === 'in_preparation'))
      .sort(byNewest);
  });

  // Cuisine : la commande la plus ancienne en premier — c'est elle qu'on prépare d'abord.
  protected readonly todo = computed(() =>
    this.realtime.orders().filter((o) => o.status === 'pending').sort(byOldest),
  );
  protected readonly inProgress = computed(() =>
    this.realtime.orders().filter((o) => o.status === 'in_preparation').sort(byOldest),
  );
  private readonly served = computed(() =>
    this.realtime.orders().filter((o) => o.status === 'served').sort(byNewest),
  );
  protected readonly ready = computed(() => this.served().slice(0, SERVED_SHOWN));
  protected readonly hiddenServed = computed(() => Math.max(0, this.served().length - SERVED_SHOWN));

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
      this.realtime.orders().filter((o) => o.status === 'pending' || o.status === 'in_preparation')
        .length,
  );
  protected readonly countServed = computed(() => this.served().length);
  protected readonly countCancelled = computed(
    () => this.realtime.orders().filter((o) => o.status === 'cancelled').length,
  );

  // Formulaire de création (vue Serveur)
  // `<input type="number">` + ngModel lie une valeur numérique (ou `null`
  // si vide), jamais une string — contrairement à un input texte classique.
  protected table: number | null = null;
  private readonly quantities = signal<Record<string, number>>({});
  private readonly constraintTexts = signal<Record<string, string>>({});
  protected readonly submitting = signal(false);

  protected readonly formTotal = computed(() => {
    const q = this.quantities();
    return this.menu().reduce((sum, m) => sum + (q[m.id] ?? 0) * m.price, 0);
  });
  protected readonly formItemCount = computed(() =>
    Object.values(this.quantities()).reduce((sum, n) => sum + n, 0),
  );

  async ngOnInit(): Promise<void> {
    // Arrivée depuis la salle 3D (« Nouvelle commande ») : table pré-remplie.
    const table = Number(this.route.snapshot.queryParamMap.get('table'));
    if (Number.isInteger(table) && table >= TABLE_MIN && table <= TABLE_MAX) {
      this.table = table;
    }
    void this.realtime.setMode(this.realtime.mode());
    this.menu.set(await this.menuApi.list());
  }

  ngOnDestroy(): void {
    this.realtime.teardown();
    this.clearTimers();
  }

  protected menuItemName(id: string): string {
    return this.menu().find((m) => m.id === id)?.name ?? id;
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

  /** Contraintes ("sans oignon"...) de tous les plats d'une commande, à plat
   * — préfixées par le nom du plat seulement s'il y en a plusieurs, pour
   * rester lisible dans un badge dédié plutôt que noyées dans le résumé. */
  protected orderConstraints(order: OrderWithId): string[] {
    const multipleItems = order.items.length > 1;
    return order.items.flatMap((it) =>
      it.constraints.map((c) => (multipleItems ? `${this.menuItemName(it.menuItemId)} : ${c}` : c)),
    );
  }

  protected qty(id: string): number {
    return this.quantities()[id] ?? 0;
  }

  protected incQty(id: string): void {
    this.quantities.update((q) => ({...q, [id]: Math.min(99, (q[id] ?? 0) + 1)}));
  }

  protected decQty(id: string): void {
    this.quantities.update((q) => ({...q, [id]: Math.max(0, (q[id] ?? 0) - 1)}));
  }

  protected constraintFor(id: string): string {
    return this.constraintTexts()[id] ?? '';
  }

  protected setConstraint(id: string, value: string): void {
    this.constraintTexts.update((c) => ({...c, [id]: value}));
  }

  protected async submitOrder(): Promise<void> {
    const items = this.menu()
      .map((m) => ({
        menuItemId: m.id,
        quantity: this.qty(m.id),
        constraints: this.constraintFor(m.id).trim() ? [this.constraintFor(m.id).trim()] : [],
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
      this.constraintTexts.set({});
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

  protected dismissNotice(): void {
    this.notice.set(null);
  }

  protected logout(): void {
    this.realtime.teardown();
    void this.auth.logout();
    void this.router.navigateByUrl('/login');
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
  }
}
