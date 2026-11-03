import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {Prisma, RestaurantTable, TableStatus} from '@prisma/client';
import type {ReserveTable, SeatTable, TableAction} from '@resto/shared';
import {EventLogService} from '../events/event-log.service.js';
import {PrismaService} from '../prisma/prisma.service.js';

/** Libellés affichés à l'utilisateur dans les messages d'erreur (mêmes que l'interface). */
const STATUS_LABELS: Record<TableStatus, string> = {
  free: 'Libre',
  occupied: 'Occupée',
  reserved: 'Réservée',
};

const ACTIVE_ORDER_STATUSES = ['pending', 'in_preparation', 'ready'] as const;

/**
 * Occupation des tables de la salle (jumeau numérique).
 *
 * Cycle de vie : libre → occupée → libre, et libre → réservée → occupée (arrivée)
 * ou → libre (réservation annulée). Chaque changement passe par une mise à jour
 * conditionnelle sur l'état attendu : si deux personnes agissent en même temps
 * sur la même table, la seconde reçoit un 409 au lieu d'écraser la première.
 *
 * Comme pour les commandes, chaque changement est publié par `EventLogService`
 * (journal + bus interne) ; les transports temps réel ne font que le diffuser.
 */
@Injectable()
export class TableService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eventLog: EventLogService,
  ) {}

  list() {
    return this.prisma.restaurantTable.findMany({orderBy: {number: 'asc'}});
  }

  /** Installe des clients sur une table libre, ou accueille une réservation. */
  async seat(number: number, input: SeatTable) {
    const table = await this.get(number);
    this.expectStatus(table, input.expectedStatus);
    this.checkCapacity(table, input.guests);

    return this.transition(table, input.expectedStatus, 'seated', {
      status: 'occupied',
      guests: input.guests,
      groupName: input.groupName || table.reservationName || null,
      occupiedSince: new Date(),
      reservationName: null,
      reservationTime: null,
      reservationGuests: null,
    });
  }

  /** Ajoute ou retire des personnes à une table occupée. */
  async updateGuests(number: number, guests: number) {
    const table = await this.get(number);
    this.expectStatus(table, 'occupied');
    this.checkCapacity(table, guests);
    return this.transition(table, 'occupied', 'guests_changed', {guests});
  }

  /** Fin de service : impossible tant qu'une commande de la table est en cours. */
  async release(number: number) {
    const table = await this.get(number);
    this.expectStatus(table, 'occupied');

    const active = await this.prisma.order.count({
      where: {tableNumber: number, status: {in: [...ACTIVE_ORDER_STATUSES]}},
    });
    if (active > 0) {
      throw new ConflictException(
        `Impossible de libérer la table ${number} : ${active} commande${active > 1 ? 's sont' : ' est'} encore en cours.`,
      );
    }

    return this.transition(table, 'occupied', 'released', {
      status: 'free',
      guests: 0,
      groupName: null,
      occupiedSince: null,
    });
  }

  async reserve(number: number, input: ReserveTable) {
    const table = await this.get(number);
    this.expectStatus(table, 'free');
    this.checkCapacity(table, input.guests);
    return this.transition(table, 'free', 'reserved', {
      status: 'reserved',
      reservationName: input.name,
      reservationTime: input.time,
      reservationGuests: input.guests,
    });
  }

  async cancelReservation(number: number) {
    const table = await this.get(number);
    this.expectStatus(table, 'reserved');
    return this.transition(table, 'reserved', 'reservation_cancelled', {
      status: 'free',
      reservationName: null,
      reservationTime: null,
      reservationGuests: null,
    });
  }

  private async get(number: number): Promise<RestaurantTable> {
    const table = await this.prisma.restaurantTable.findUnique({where: {number}});
    if (!table) {
      throw new NotFoundException(`La table ${number} n'existe pas`);
    }
    return table;
  }

  private expectStatus(table: RestaurantTable, expected: TableStatus): void {
    if (table.status !== expected) {
      throw new ConflictException(
        `La table ${table.number} a changé d'état entre-temps : elle est maintenant « ${STATUS_LABELS[table.status]} ».`,
      );
    }
  }

  private checkCapacity(table: RestaurantTable, guests: number): void {
    if (guests > table.capacity) {
      throw new UnprocessableEntityException(
        `La table ${table.number} accueille ${table.capacity} personnes au maximum.`,
      );
    }
  }

  /**
   * Mise à jour conditionnelle (`where status = expected`) puis publication.
   * Si l'état a changé entre la lecture et l'écriture, rien n'est écrit : 409.
   */
  private async transition(
    table: RestaurantTable,
    expected: TableStatus,
    action: TableAction,
    data: Prisma.RestaurantTableUpdateManyMutationInput,
  ) {
    const {count} = await this.prisma.restaurantTable.updateMany({
      where: {number: table.number, status: expected},
      data,
    });
    if (count === 0) {
      const current = await this.get(table.number);
      this.expectStatus(current, expected);
    }

    const updated = await this.get(table.number);
    // Le journal stocke du JSON : les dates deviennent des chaînes ISO.
    const snapshot = JSON.parse(JSON.stringify(updated)) as Record<string, unknown>;
    await this.eventLog.publish('table_updated', {...snapshot, action});
    return updated;
  }
}
