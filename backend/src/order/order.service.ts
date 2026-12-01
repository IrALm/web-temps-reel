import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {CreateOrder, OrderStatus} from '@resto/shared';
import {EventLogService} from '../events/event-log.service.js';
import {PrismaService} from '../prisma/prisma.service.js';

export type CreateOrderInput = CreateOrder;

/** Libellés affichés à l'utilisateur dans les messages d'erreur (mêmes que l'interface). */
const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'À préparer',
  in_preparation: 'En préparation',
  ready: 'Prête au passe',
  served: 'Servie',
  cancelled: 'Annulée',
};

/**
 * Transitions valides du cycle de vie d'une commande :
 * pending -> in_preparation -> ready (prête au passe) -> served
 * pending | in_preparation | ready -> cancelled
 * served -> ready : annulation d'un « servie » tapé par erreur, seulement
 * pendant UNDO_SERVED_MS. cancelled est terminal.
 */
const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['in_preparation', 'cancelled'],
  in_preparation: ['ready', 'cancelled'],
  ready: ['served', 'cancelled'],
  served: ['ready'],
  cancelled: [],
};

/** Délai pendant lequel le serveur peut annuler un « servie » (30 s affichées + marge réseau). */
export const UNDO_SERVED_MS = 35_000;

/** Fenêtre du « service en cours » renvoyée par `list()`. */
const SERVICE_WINDOW_MS = 18 * 60 * 60 * 1000;
const HISTORY_MAX_MS = 70 * 24 * 60 * 60 * 1000;

@Injectable()
export class OrderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eventLog: EventLogService,
  ) {}

  /**
   * Commandes du service en cours : les 18 dernières heures, plus toute
   * commande encore active. C'est ce que reçoivent la cuisine, la salle et
   * les 5 modes temps réel (le polling la recharge toutes les 4 s) :
   * l'historique, lui, passe par `history()`.
   */
  list() {
    return this.prisma.order.findMany({
      where: {
        OR: [
          {createdAt: {gte: new Date(Date.now() - SERVICE_WINDOW_MS)}},
          {status: {in: ['pending', 'in_preparation', 'ready']}},
        ],
      },
      include: {items: true},
      orderBy: {createdAt: 'desc'},
    });
  }

  /** Identifiant du dernier événement enregistré (0 si aucun). */
  async latestEventId(): Promise<number> {
    const agg = await this.prisma.event.aggregate({_max: {id: true}});
    return agg._max.id ?? 0;
  }

  /**
   * Historique compact pour le tableau de bord du responsable : commandes
   * passées entre `from` (inclus) et `to` (exclu), plage limitée à 70 jours.
   */
  async history(from: Date, to: Date) {
    if (!(from < to) || to.getTime() - from.getTime() > HISTORY_MAX_MS) {
      throw new BadRequestException('Période invalide (70 jours au plus)');
    }
    const orders = await this.prisma.order.findMany({
      where: {createdAt: {gte: from, lt: to}},
      select: {
        id: true,
        tableNumber: true,
        waiterId: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        items: {select: {menuItemId: true, quantity: true}},
      },
      orderBy: {createdAt: 'asc'},
    });
    return orders.map((o) => ({
      id: o.id,
      tableNumber: o.tableNumber,
      waiterId: o.waiterId,
      status: o.status,
      createdAt: o.createdAt.toISOString(),
      updatedAt: o.updatedAt.toISOString(),
      items: o.items.map((i) => ({menuItemId: i.menuItemId, quantity: i.quantity, constraints: []})),
    }));
  }

  async create(input: CreateOrderInput) {
    const menuItemIds = [...new Set(input.items.map((item) => item.menuItemId))];
    const knownItems = await this.prisma.menuItem.count({where: {id: {in: menuItemIds}}});
    if (knownItems !== menuItemIds.length) {
      throw new BadRequestException('Plat inconnu dans la commande');
    }

    const order = await this.prisma.order.create({
      data: {
        tableNumber: input.tableNumber,
        waiterId: input.waiterId,
        status: 'pending',
        items: {
          create: input.items.map((item) => ({
            menuItemId: item.menuItemId,
            quantity: item.quantity,
            constraints: item.constraints ?? [],
          })),
        },
      },
      include: {items: true},
    });

    await this.eventLog.publish('order_created', {
      orderId: order.id,
      tableNumber: order.tableNumber,
      waiterId: order.waiterId,
      items: order.items,
      status: order.status,
    });

    return order;
  }

  /**
   * Fait passer une commande de `expectedStatus` à `requestedStatus`.
   * `expectedStatus` est le dernier statut observé par l'appelant : si la
   * commande a déjà évolué entre-temps (un autre client l'a modifiée en
   * premier), on lève un conflit plutôt que d'écraser silencieusement le
   * changement concurrent.
   */
  async updateStatus(
    orderId: string,
    expectedStatus: OrderStatus,
    requestedStatus: OrderStatus,
  ) {
    const order = await this.prisma.order.findUnique({where: {id: orderId}});

    if (!order) {
      throw new NotFoundException("Cette commande n'existe plus");
    }

    if (order.status !== expectedStatus) {
      throw this.conflict(order);
    }

    if (!ALLOWED_TRANSITIONS[order.status].includes(requestedStatus)) {
      throw new UnprocessableEntityException(
        `Une commande « ${STATUS_LABELS[order.status]} » ne peut pas passer à « ${STATUS_LABELS[requestedStatus]} ».`,
      );
    }

    if (
      order.status === 'served' &&
      requestedStatus === 'ready' &&
      Date.now() - order.updatedAt.getTime() > UNDO_SERVED_MS
    ) {
      throw new UnprocessableEntityException(
        `Trop tard pour annuler : la commande de la table ${order.tableNumber} est servie depuis plus de 30 secondes.`,
      );
    }

    // Écriture conditionnelle (verrou optimiste) : elle n'a lieu que si la
    // commande est encore exactement celle lue plus haut. Deux requêtes
    // simultanées peuvent passer toutes les vérifications ci-dessus ; une
    // seule modifie la ligne, l'autre reçoit un 409.
    const {count} = await this.prisma.order.updateMany({
      where: {id: orderId, status: order.status, updatedAt: order.updatedAt},
      data: {status: requestedStatus},
    });
    if (count === 0) {
      const current = await this.prisma.order.findUnique({where: {id: orderId}});
      if (!current) {
        throw new NotFoundException("Cette commande n'existe plus");
      }
      throw this.conflict(current);
    }

    const updated = await this.prisma.order.findUniqueOrThrow({where: {id: orderId}});

    await this.eventLog.publish('order_status_updated', {
      orderId: updated.id,
      previousStatus: order.status,
      status: updated.status,
    });

    return updated;
  }

  private conflict(order: {tableNumber: number; status: OrderStatus}): ConflictException {
    return new ConflictException(
      `La commande de la table ${order.tableNumber} a déjà été modifiée par quelqu'un d'autre : elle est maintenant « ${STATUS_LABELS[order.status]} ».`,
    );
  }
}
