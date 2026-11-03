import {isPlatformBrowser} from '@angular/common';
import {Injectable, PLATFORM_ID, inject, signal} from '@angular/core';
import {Subject} from 'rxjs';
import {io, type Socket} from 'socket.io-client';
import {
  orderCreatedEventSchema,
  orderStatusUpdatedEventSchema,
  tableUpdatedEventSchema,
  type OrderStatus,
  type RestaurantTable,
  type TableAction,
} from '@resto/shared';
import {socketIoUrl} from '../config';
import {AuthService} from './auth.service';
import {OrdersApiService, type OrderWithId} from './orders-api.service';
import {TablesApiService} from './tables-api.service';

export type FloorConnection = 'connecting' | 'live' | 'reconnecting';

/** Événements utiles à l'animation de la scène (déplacement des serveurs…). */
export type FloorEvent =
  | {kind: 'table'; table: number; action: TableAction}
  | {kind: 'order'; table: number; status: OrderStatus};

/**
 * État synchronisé de la salle pour le jumeau numérique : tables et commandes.
 *
 * Réutilise le gateway Socket.IO existant (salle `restaurant:main`, qui reçoit
 * déjà les événements de commande) et l'authentification par cookie. À chaque
 * connexion — y compris après une reconnexion automatique de Socket.IO —
 * l'état complet est rechargé par REST, puis les événements `table:updated`,
 * `order:created` et `order:status-updated` sont appliqués au fil de l'eau.
 * Aucune règle métier ici : le serveur reste l'autorité.
 */
@Injectable({providedIn: 'root'})
export class FloorStateService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly auth = inject(AuthService);
  private readonly tablesApi = inject(TablesApiService);
  private readonly ordersApi = inject(OrdersApiService);

  readonly tables = signal<RestaurantTable[]>([]);
  readonly orders = signal<OrderWithId[]>([]);
  readonly connection = signal<FloorConnection>('connecting');
  readonly loaded = signal(false);
  readonly events = new Subject<FloorEvent>();

  private socket: Socket | null = null;

  connect(): void {
    if (this.socket || !isPlatformBrowser(this.platformId)) {
      return;
    }
    const socket = io(socketIoUrl());
    this.socket = socket;

    socket.on('connect', () => {
      this.connection.set('live');
      void this.resync();
    });
    socket.on('disconnect', () => this.connection.set('reconnecting'));
    socket.on('connect_error', (error) => {
      this.connection.set('reconnecting');
      if (error.message === 'unauthorized') {
        void this.auth.recoverSession().then((ok) => ok && socket.connect());
      }
    });

    socket.on('table:updated', (raw: unknown) => {
      const parsed = tableUpdatedEventSchema.safeParse(raw);
      if (!parsed.success) return;
      const {action, eventId: _e, createdAt: _c, ...table} = parsed.data;
      this.upsertTable(table);
      this.events.next({kind: 'table', table: table.number, action});
    });

    socket.on('order:created', (raw: unknown) => {
      const parsed = orderCreatedEventSchema.safeParse(raw);
      if (!parsed.success) return;
      const evt = parsed.data;
      this.orders.update((list) =>
        list.some((o) => o.id === evt.orderId)
          ? list
          : [
              {
                id: evt.orderId,
                tableNumber: evt.tableNumber,
                waiterId: evt.waiterId,
                items: evt.items,
                status: evt.status,
                createdAt: evt.createdAt.toISOString(),
                updatedAt: evt.createdAt.toISOString(),
              },
              ...list,
            ],
      );
      this.events.next({kind: 'order', table: evt.tableNumber, status: evt.status});
    });

    socket.on('order:status-updated', (raw: unknown) => {
      const parsed = orderStatusUpdatedEventSchema.safeParse(raw);
      if (!parsed.success) return;
      const evt = parsed.data;
      let table: number | null = null;
      this.orders.update((list) =>
        list.map((o) => {
          if (o.id !== evt.orderId) return o;
          table = o.tableNumber;
          return {...o, status: evt.status, updatedAt: evt.createdAt.toISOString()};
        }),
      );
      if (table !== null) {
        this.events.next({kind: 'order', table, status: evt.status});
      }
    });
  }

  disconnect(): void {
    this.socket?.close();
    this.socket = null;
    this.connection.set('connecting');
  }

  /** État initial (et après chaque reconnexion) : la source de vérité est l'API. */
  async resync(): Promise<void> {
    try {
      const [tables, orders] = await Promise.all([this.tablesApi.list(), this.ordersApi.list()]);
      this.tables.set(tables);
      this.orders.set(orders);
      this.loaded.set(true);
    } catch {
      // Session perdue ou serveur injoignable : l'intercepteur gère le 401,
      // la prochaine reconnexion relancera la synchronisation.
    }
  }

  /** Applique l'état renvoyé par une action, sans attendre l'écho temps réel. */
  applyTable(table: RestaurantTable): void {
    this.upsertTable(table);
  }

  /** Ignore un état plus ancien que celui déjà connu (événements reçus dans le désordre). */
  private upsertTable(table: RestaurantTable): void {
    this.tables.update((list) => {
      const current = list.find((t) => t.number === table.number);
      if (current && current.updatedAt.getTime() > table.updatedAt.getTime()) {
        return list;
      }
      return current
        ? list.map((t) => (t.number === table.number ? table : t))
        : [...list, table].sort((a, b) => a.number - b.number);
    });
  }
}
