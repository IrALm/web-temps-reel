import {DatePipe, DecimalPipe} from '@angular/common';
import {Component, DestroyRef, computed, effect, inject, input, output, signal, untracked} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {Router} from '@angular/router';
import type {RestaurantTable} from '@resto/shared';
import {AuthService} from '../../core/services/auth.service';
import {FloorStateService} from '../../core/services/floor-state.service';
import type {MenuItemWithId} from '../../core/services/menu-api.service';
import type {OrderWithId} from '../../core/services/orders-api.service';
import {TablesApiService} from '../../core/services/tables-api.service';
import {RestaurantService} from '../../core/services/restaurant.service';
import {describeHttpError} from '../../shared/http-error';
import {ORDER_STATUS_META} from '../../shared/order-status';

type Notice = {kind: 'error' | 'success'; text: string};
type Confirm = {title: string; message: string; label: string; run: () => Promise<void>};

export const ZONE_LABELS: Partial<Record<string, string>> = {
  salle: 'Salle',
  terrasse: 'Terrasse',
  bar: 'Bar',
  banquettes: 'Banquettes',
};
const STATUS_LABELS: Record<RestaurantTable['status'], string> = {
  free: 'Libre',
  occupied: 'Occupée',
  reserved: 'Réservée',
};

/**
 * Panneau d'une table : état, convives, réservation, commandes et actions
 * contextuelles. Chaque action appelle l'API ; l'état affiché vient ensuite
 * de la réponse du serveur et de l'écho temps réel (jamais d'une hypothèse locale).
 */
@Component({
  selector: 'app-table-panel',
  imports: [FormsModule, DatePipe, DecimalPipe],
  templateUrl: './table-panel.component.html',
  styleUrl: './table-panel.component.css',
  host: {'(document:keydown.escape)': 'onEscape()'},
})
export class TablePanelComponent {
  readonly table = input.required<RestaurantTable>();
  readonly orders = input.required<OrderWithId[]>();
  readonly menu = input.required<MenuItemWithId[]>();
  readonly waiterNames = input.required<Partial<Record<string, string>>>();
  readonly closed = output<void>();

  private readonly api = inject(TablesApiService);
  private readonly floor = inject(FloorStateService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly restaurant = inject(RestaurantService);

  /** Nom de la zone (et du niveau s'il y en a plusieurs), d'après la configuration du restaurant. */
  protected zoneName(key: string): string {
    const levels = this.restaurant.levels();
    for (const l of levels) {
      const z = l.zones.find((x) => x.key === key);
      if (z) return levels.length > 1 ? `${l.name} · ${z.label}` : z.label;
    }
    return ZONE_LABELS[key] ?? key;
  }

  protected readonly statusMeta = ORDER_STATUS_META;
  protected readonly zoneLabels = ZONE_LABELS;
  protected readonly statusLabels = STATUS_LABELS;

  protected readonly busy = signal(false);
  protected readonly notice = signal<Notice | null>(null);
  protected readonly confirm = signal<Confirm | null>(null);
  protected readonly expanded = signal<string | null>(null);
  protected readonly now = signal(Date.now());

  protected seatGuests = 2;
  protected groupName = '';
  protected reservationName = '';
  protected reservationTime = nextHalfHour();
  protected reservationGuests = 2;

  /** Le service en salle revient au serveur et au responsable ; la cuisine consulte. */
  protected readonly canManage = computed(() => {
    const role = this.auth.user()?.role;
    return role === 'waiter' || role === 'manager';
  });
  protected readonly seatSlots = computed(() => Array.from({length: this.table().capacity}, (_, i) => i));
  protected readonly isWaiter = computed(() => this.auth.user()?.role === 'waiter');
  protected readonly activeOrders = computed(
    () =>
      this.orders().filter((o) => o.status === 'pending' || o.status === 'in_preparation' || o.status === 'ready')
        .length,
  );
  protected readonly tableTotal = computed(() =>
    this.orders()
      .filter((o) => o.status !== 'cancelled')
      .reduce((sum, o) => sum + this.orderTotal(o), 0),
  );

  private noticeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    const ticker = setInterval(() => this.now.set(Date.now()), 30_000);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(ticker);
      if (this.noticeTimer) clearTimeout(this.noticeTimer);
    });

    // Nouvelle table sélectionnée ou changement d'état : formulaires réinitialisés.
    effect(() => {
      const t = this.table();
      const key = `${t.number}:${t.status}`;
      untracked(() => {
        if (key === this.lastKey) return;
        // Autre table : le message de l'action précédente ne la concerne pas.
        if (this.lastKey.split(':')[0] !== String(t.number)) this.notice.set(null);
        this.lastKey = key;
        this.seatGuests = Math.min(t.reservationGuests ?? 2, t.capacity);
        this.reservationGuests = Math.min(2, t.capacity);
        this.groupName = '';
        this.reservationName = '';
        this.confirm.set(null);
        this.expanded.set(null);
      });
    });
  }
  private lastKey = '';

  // ------------------------------------------------------------- Affichage

  protected sinceLabel(date: Date | null): string {
    if (!date) return '';
    const minutes = Math.max(0, Math.round((this.now() - date.getTime()) / 60_000));
    return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
  }

  protected reservationDelay(date: Date | null): string {
    if (!date) return '';
    const minutes = Math.round((date.getTime() - this.now()) / 60_000);
    if (minutes > 0)
      return `dans ${minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`}`;
    if (minutes === 0) return 'maintenant';
    return `en retard de ${-minutes} min`;
  }

  protected itemName(id: string): string {
    return this.menu().find((m) => m.id === id)?.name ?? 'Plat';
  }

  protected orderTotal(order: OrderWithId): number {
    return order.items.reduce(
      (sum, it) => sum + it.quantity * (this.menu().find((m) => m.id === it.menuItemId)?.price ?? 0),
      0,
    );
  }

  protected itemCount(order: OrderWithId): number {
    return order.items.reduce((sum, it) => sum + it.quantity, 0);
  }

  protected toggle(order: OrderWithId): void {
    this.expanded.set(this.expanded() === order.id ? null : order.id);
  }

  protected step(field: 'seatGuests' | 'reservationGuests', delta: number): void {
    this[field] = Math.min(this.table().capacity, Math.max(1, this[field] + delta));
  }

  // --------------------------------------------------------------- Actions

  protected seat(): Promise<void> {
    const t = this.table();
    return this.run(
      () =>
        this.api.seat(t.number, this.seatGuests, t.status === 'reserved' ? 'reserved' : 'free', this.groupName.trim()),
      t.status === 'reserved'
        ? `Arrivée enregistrée : ${this.seatGuests} personnes à la table ${t.number}.`
        : `${this.seatGuests} personne${this.seatGuests > 1 ? 's' : ''} installée${this.seatGuests > 1 ? 's' : ''} à la table ${t.number}.`,
    );
  }

  protected changeGuests(delta: number): Promise<void> {
    const t = this.table();
    const guests = t.guests + delta;
    if (guests < 1 || guests > t.capacity) return Promise.resolve();
    return this.run(() => this.api.updateGuests(t.number, guests), null);
  }

  protected reserve(): Promise<void> {
    const t = this.table();
    const name = this.reservationName.trim();
    const time = parseTime(this.reservationTime);
    if (!name) {
      this.showNotice('error', 'Indiquez le nom de la réservation.');
      return Promise.resolve();
    }
    if (!time) {
      this.showNotice('error', "Indiquez l'heure d'arrivée prévue.");
      return Promise.resolve();
    }
    return this.run(
      () => this.api.reserve(t.number, name, time, this.reservationGuests),
      `Table ${t.number} réservée pour ${name}.`,
    );
  }

  protected askRelease(): void {
    const t = this.table();
    this.confirm.set({
      title: `Libérer la table ${t.number} ?`,
      message: `Les ${t.guests} client${t.guests > 1 ? 's quittent' : ' quitte'} la table, qui redevient disponible pour de nouveaux clients.`,
      label: 'Libérer la table',
      run: () => this.run(() => this.api.release(t.number), `Table ${t.number} libérée.`),
    });
  }

  protected askCancelReservation(): void {
    const t = this.table();
    this.confirm.set({
      title: 'Annuler la réservation ?',
      message: `La réservation de ${t.reservationName ?? 'ce client'} est supprimée et la table ${t.number} redevient libre.`,
      label: 'Annuler la réservation',
      run: () => this.run(() => this.api.cancelReservation(t.number), 'Réservation annulée.'),
    });
  }

  protected async confirmAction(): Promise<void> {
    const pending = this.confirm();
    this.confirm.set(null);
    await pending?.run();
  }

  protected openChat(order: OrderWithId): void {
    void this.router.navigate(['/chat'], {queryParams: {channel: `order-${order.id}`}});
  }

  protected newOrder(): void {
    void this.router.navigate(['/orders'], {queryParams: {table: this.table().number}});
  }

  protected onEscape(): void {
    if (this.confirm()) {
      this.confirm.set(null);
    } else {
      this.closed.emit();
    }
  }

  private async run(action: () => Promise<RestaurantTable>, success: string | null): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      this.floor.applyTable(await action());
      if (success) this.showNotice('success', success);
    } catch (error) {
      this.showNotice('error', describeHttpError(error));
      // L'état local a pu dériver (conflit) : on se réaligne sur le serveur.
      void this.floor.resync();
    } finally {
      this.busy.set(false);
    }
  }

  private showNotice(kind: Notice['kind'], text: string): void {
    this.notice.set({kind, text});
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.notice.set(null), 5000);
  }
}

/** Prochaine demi-heure, au format HH:mm (valeur par défaut d'une réservation). */
function nextHalfHour(): string {
  const d = new Date(Date.now() + 30 * 60_000);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** « 20:30 » → aujourd'hui à 20 h 30, ou demain si l'heure est déjà passée de plus d'une heure. */
function parseTime(value: string): Date | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const d = new Date();
  d.setHours(Number(match[1]), Number(match[2]), 0, 0);
  if (d.getTime() < Date.now() - 60 * 60_000) d.setDate(d.getDate() + 1);
  return d;
}
