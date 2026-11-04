import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Res,
  Sse,
} from '@nestjs/common';
import type {Response} from 'express';
import {
  orderCreateCommandSchema,
  updateOrderStatusSchema,
  type OrderCreateCommand,
  type UpdateOrderStatus,
} from '@resto/shared';
import type {AuthenticatedUser} from '../auth/auth.service.js';
import {CurrentUser} from '../auth/session.guard.js';
import {ZodValidationPipe} from '../common/zod-validation.pipe.js';
import {OrderAuthorizationService} from './order-authorization.service.js';
import {OrderSseService} from './order-sse.service.js';
import {OrderUpdatesService} from './order-updates.service.js';
import {OrderService} from './order.service.js';

@Controller('orders')
export class OrdersController {
  constructor(
    private readonly orderService: OrderService,
    private readonly orderUpdates: OrderUpdatesService,
    private readonly orderSse: OrderSseService,
    private readonly orderAuth: OrderAuthorizationService,
  ) {}

  /**
   * État initial des commandes. L'en-tête `X-Event-Cursor` donne le dernier
   * événement connu, lu AVANT la liste : un client long polling / SSE /
   * WebSocket s'abonne à partir de ce curseur et ne rate (ni ne rejoue) rien.
   */
  @Get()
  async list(@Res({passthrough: true}) res: Response) {
    const cursor = await this.orderService.latestEventId();
    const orders = await this.orderService.list();
    res.setHeader('X-Event-Cursor', String(cursor));
    return orders;
  }

  /** Historique des ventes (tableau de bord) : réservé au responsable. */
  @Get('history')
  history(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    if (user.role !== 'manager') {
      throw new ForbiddenException("L'historique est réservé au responsable");
    }
    const start = new Date(from ?? '');
    const end = new Date(to ?? '');
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new BadRequestException('Paramètres from / to attendus (dates ISO)');
    }
    return this.orderService.history(start, end);
  }

  /**
   * Long polling : la requête reste ouverte jusqu'à ce qu'un nouvel
   * événement de commande arrive (ou jusqu'au timeout). Le client rappelle
   * cet endpoint en boucle avec `after` = le plus grand `eventId` déjà vu.
   */
  @Get('updates')
  updates(@Query('after') after?: string) {
    const cursor = after ? Number(after) : 0;
    return this.orderUpdates.waitForUpdates(Number.isFinite(cursor) ? cursor : 0);
  }

  /**
   * SSE : flux Server-Sent Events. `Last-Event-ID` est renvoyé
   * automatiquement par `EventSource` à la reconnexion ; `after` est le
   * repli pour la toute première connexion (ou un client non-navigateur).
   */
  @Sse('stream')
  stream(
    @Headers('last-event-id') lastEventId?: string,
    @Query('after') after?: string,
  ) {
    const cursor = Number(lastEventId ?? after ?? 0);
    return this.orderSse.streamSince(Number.isFinite(cursor) ? cursor : 0);
  }

  /**
   * L'identité vient de la session (cookie JWT vérifié par SessionGuard),
   * jamais d'un `waiterId` fourni dans le corps de la requête.
   */
  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(orderCreateCommandSchema)) body: OrderCreateCommand,
  ) {
    if (!this.orderAuth.canCreate(user.role)) {
      throw new ForbiddenException('Ce rôle ne peut pas créer de commande');
    }
    return this.orderService.create({...body, waiterId: user.id});
  }

  @Patch(':id/status')
  updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateOrderStatusSchema))
    body: UpdateOrderStatus,
  ) {
    if (!this.orderAuth.canUpdateStatus(user.role, body.requestedStatus, body.expectedStatus)) {
      throw new ForbiddenException('Ce rôle ne peut pas appliquer cette transition');
    }
    return this.orderService.updateStatus(
      id,
      body.expectedStatus,
      body.requestedStatus,
    );
  }
}
