import {DatePipe, DecimalPipe, isPlatformBrowser} from '@angular/common';
import {Component, DestroyRef, PLATFORM_ID, computed, inject, input, output, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import type {OrderStatus} from '@resto/shared';
import type {MenuItemWithId} from '../../core/services/menu-api.service';
import type {OrderWithId} from '../../core/services/orders-api.service';
import {ORDER_STATUS_META} from '../../shared/order-status';
import {OrderPhotoCarouselComponent} from '../../shared/order-photo-carousel/order-photo-carousel.component';
import {type SortOption, SortMenuComponent} from '../../shared/sort-menu/sort-menu.component';

export type ManagerSortKey = 'time' | 'table' | 'total' | 'items' | 'status' | 'waiter';
type StatusFilter = 'all' | 'active' | 'ready' | 'served' | 'cancelled';
type Row = {order: OrderWithId; total: number; items: number; waiter: string; photos: string[]; more: number; notes: string[]};

const STATUS_ORDER: Record<OrderStatus, number> = {pending: 0, in_preparation: 1, ready: 2, served: 3, cancelled: 4};
/** Recherche sans accents ni majuscules (« creme » trouve « Crème »). */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const SORTS: SortOption[] = [
  {value: 'time:desc', label: 'Plus récentes', icon: 'time'},
  {value: 'time:asc', label: 'Plus anciennes', icon: 'time'},
  {value: 'total:desc', label: 'Montant décroissant', icon: 'money', hint: 'Les plus grosses additions d’abord'},
  {value: 'total:asc', label: 'Montant croissant', icon: 'money'},
  {value: 'items:desc', label: "Nombre d'articles", icon: 'items'},
  {value: 'table:asc', label: 'N° de table', icon: 'table'},
  {value: 'status:asc', label: 'Statut', icon: 'status', hint: 'À préparer → servies → annulées'},
  {value: 'waiter:asc', label: 'Serveur', icon: 'person'},
];

/**
 * Vue « Tableau de commandes » du responsable : indicateurs du service,
 * recherche, filtres de statut (avec compteurs), tri, et deux présentations
 * (liste de cartes ou regroupement par table). Les actions (changer de
 * statut, annuler) sont remontées au composant parent.
 */
@Component({
  selector: 'app-manager-orders',
  imports: [FormsModule, DatePipe, DecimalPipe, OrderPhotoCarouselComponent, SortMenuComponent],
  templateUrl: './manager-orders.component.html',
  styleUrl: './manager-orders.component.css',
})
export class ManagerOrdersComponent {
  readonly orders = input.required<OrderWithId[]>();
  readonly menu = input.required<MenuItemWithId[]>();
  readonly names = input<Record<string, string>>({});
  readonly confirmingCancel = input<string | null>(null);
  readonly advance = output<{order: OrderWithId; status: OrderStatus}>();
  readonly cancel = output<OrderWithId>();

  protected readonly meta = ORDER_STATUS_META;
  protected readonly sorts = SORTS;
  protected readonly view = signal<'list' | 'tables'>('list');
  protected readonly search = signal('');
  protected readonly status = signal<StatusFilter>('all');
  protected readonly sort = signal('time:desc');
  /** Horloge des « il y a … » (rafraîchie toutes les 30 s). */
  private readonly now = signal(Date.now());

  constructor() {
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      const timer = setInterval(() => this.now.set(Date.now()), 30_000);
      inject(DestroyRef).onDestroy(() => clearInterval(timer));
    }
  }

  private readonly menuIndex = computed(() => new Map(this.menu().map((m) => [m.id, m])));

  protected readonly filters = computed(() => {
    const list = this.orders();
    const count = (f: StatusFilter) => list.filter((o) => matches(o, f)).length;
    return [
      {value: 'all' as const, label: 'Toutes', color: 'var(--line-strong)', n: list.length},
      {value: 'active' as const, label: 'En cuisine', color: 'var(--prep)', n: count('active')},
      {value: 'ready' as const, label: 'Prêtes', color: 'var(--ok)', n: count('ready')},
      {value: 'served' as const, label: 'Servies', color: 'var(--muted)', n: count('served')},
      {value: 'cancelled' as const, label: 'Annulées', color: 'var(--cancelled)', n: count('cancelled')},
    ];
  });

  protected readonly kpis = computed(() => {
    const list = this.orders();
    const kept = list.filter((o) => o.status !== 'cancelled');
    const revenue = kept.reduce((s, o) => s + this.total(o), 0);
    return [
      {label: 'En cuisine', value: String(list.filter((o) => matches(o, 'active')).length), tone: 'prep'},
      {label: 'Prêtes au passe', value: String(list.filter((o) => o.status === 'ready').length), tone: 'ready'},
      {label: 'Servies', value: String(list.filter((o) => o.status === 'served').length), tone: 'served'},
      {label: 'Chiffre du service', value: euro(revenue), tone: 'money'},
    ];
  });

  protected readonly rows = computed<Row[]>(() => {
    const words = fold(this.search().trim()).split(/\s+/).filter(Boolean);
    const [key, dir] = this.sort().split(':') as [ManagerSortKey, 'asc' | 'desc'];
    const menu = this.menuIndex();
    const rows = this.orders()
      .filter((o) => matches(o, this.status()))
      .map((o) => {
        const photos = [...new Set(o.items.map((it) => menu.get(it.menuItemId)?.imageUrl).filter((u): u is string => !!u))];
        return {
          order: o,
          total: this.total(o),
          items: o.items.reduce((n, it) => n + it.quantity, 0),
          waiter: this.waiter(o.waiterId),
          photos: photos.slice(0, 4),
          more: Math.max(0, photos.length - 4),
          notes: o.items.flatMap((it) => it.constraints),
        };
      })
      .filter((r) => {
        if (!words.length) return true;
        // Table (« 12 » ou « t12 »), n° de commande, plats, précisions, serveur, statut.
        const hay = fold(
          [
            `t${r.order.tableNumber}`,
            `table ${r.order.tableNumber}`,
            this.code(r.order.id),
            r.waiter,
            this.meta[r.order.status].label,
            ...r.order.items.map((it) => this.name(it.menuItemId)),
            ...r.notes,
          ].join(' '),
        );
        return words.every((w) => hay.includes(w));
      });
    const value = (r: Row): number | string =>
      key === 'table'
        ? r.order.tableNumber
        : key === 'total'
          ? r.total
          : key === 'items'
            ? r.items
            : key === 'status'
              ? STATUS_ORDER[r.order.status]
              : key === 'waiter'
                ? fold(r.waiter)
                : r.order.createdAt;
    const sign = dir === 'asc' ? 1 : -1;
    return rows.sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      const cmp = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb));
      // À égalité, la plus récente d'abord.
      return cmp !== 0 ? cmp * sign : b.order.createdAt.localeCompare(a.order.createdAt);
    });
  });
  protected readonly rowsTotal = computed(() => this.rows().reduce((s, r) => s + (r.order.status === 'cancelled' ? 0 : r.total), 0));

  /** Vue « Par table » : mêmes filtres, regroupées par numéro de table. */
  protected readonly groups = computed(() => {
    const map = new Map<number, OrderWithId[]>();
    for (const r of this.rows()) {
      const list = map.get(r.order.tableNumber) ?? [];
      list.push(r.order);
      map.set(r.order.tableNumber, list);
    }
    return [...map.entries()].map(([table, orders]) => ({table, orders})).sort((a, b) => a.table - b.table);
  });

  /** Clic sur un en-tête de colonne : trie par cette colonne, un second clic inverse le sens. */
  protected sortBy(key: ManagerSortKey): void {
    const [cur, dir] = this.sort().split(':');
    const natural = key === 'table' || key === 'waiter' || key === 'status' ? 'asc' : 'desc';
    this.sort.set(`${key}:${cur === key ? (dir === 'asc' ? 'desc' : 'asc') : natural}`);
  }

  protected ariaSort(key: ManagerSortKey): 'ascending' | 'descending' | 'none' {
    const [cur, dir] = this.sort().split(':');
    return cur !== key ? 'none' : dir === 'asc' ? 'ascending' : 'descending';
  }

  protected clearFilters(): void {
    this.search.set('');
    this.status.set('all');
  }

  /** N° court lisible : 4 derniers caractères alphanumériques de l'identifiant. */
  protected code(id: string): string {
    return id.replace(/[^a-z0-9]/gi, '').slice(-4).toUpperCase();
  }

  protected name(id: string): string {
    return this.menuIndex().get(id)?.name ?? id;
  }

  protected waiter(id: string): string {
    return this.names()[id]?.split(' ')[0] ?? '';
  }

  protected total(o: OrderWithId): number {
    const menu = this.menuIndex();
    return o.items.reduce((s, it) => s + it.quantity * (menu.get(it.menuItemId)?.price ?? 0), 0);
  }

  protected summary(o: OrderWithId): string {
    return o.items.map((it) => `${it.quantity}× ${this.name(it.menuItemId)}`).join(', ');
  }

  /** Heure seule pour aujourd'hui, date + heure sinon. */
  protected timeFormat(o: OrderWithId): string {
    return new Date(o.createdAt).toDateString() === new Date().toDateString() ? 'HH:mm' : 'dd/MM HH:mm';
  }

  protected ago(o: OrderWithId): string {
    const min = Math.max(0, Math.round((this.now() - new Date(o.createdAt).getTime()) / 60000));
    if (min < 1) return "à l'instant";
    if (min < 60) return `il y a ${min} min`;
    const h = Math.floor(min / 60);
    return h < 24 ? `il y a ${h} h ${String(min % 60).padStart(2, '0')}` : `il y a ${Math.floor(h / 24)} j`;
  }

  protected cancelLabel(o: OrderWithId): string {
    const verb = this.confirmingCancel() === o.id ? "Confirmer l'annulation" : 'Annuler';
    return `${verb} de la commande de la table ${o.tableNumber}`;
  }

  protected constraints(o: OrderWithId): string[] {
    const many = o.items.length > 1;
    return o.items.flatMap((it) => it.constraints.map((c) => (many ? `${this.name(it.menuItemId)} : ${c}` : c)));
  }
}

function matches(o: OrderWithId, f: StatusFilter): boolean {
  switch (f) {
    case 'all':
      return true;
    case 'active':
      return o.status === 'pending' || o.status === 'in_preparation';
    default:
      return o.status === f;
  }
}

function euro(n: number): string {
  return n.toLocaleString('fr-FR', {style: 'currency', currency: 'EUR', maximumFractionDigits: 0});
}
