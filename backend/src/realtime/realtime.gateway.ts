import {Logger} from '@nestjs/common';
import {OnEvent} from '@nestjs/event-emitter';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayInit,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  chatMessageCreateCommandSchema,
  orderCreateCommandSchema,
  orderStatusUpdateCommandSchema,
  type UserRole,
} from '@resto/shared';
import type {Server, Socket} from 'socket.io';
import {SessionService} from '../auth/session.service.js';
import {ChatService, GENERAL_CHANNEL} from '../chat/chat.service.js';
import {OrderAuthorizationService} from '../order/order-authorization.service.js';
import {OrderService} from '../order/order.service.js';

type Ack = {accepted: boolean; errorCode?: string; [key: string]: unknown};

const ROOM_MAIN = 'restaurant:main';
const ROOM_KITCHEN = 'restaurant:main:kitchen';
const ROOM_SERVICE = 'restaurant:main:service';

function channelRoom(channelId: string): string {
  return `channel:${channelId}`;
}

/**
 * Gateway Socket.IO unique pour les commandes et le chat — réunit ce que les
 * séances précédentes traitaient séparément (HTTP, SSE, WebSocket natif).
 *
 * Comme pour le WebSocket natif du chat, ce gateway ne fait que déclencher
 * les services métier (OrderService/ChatService) et se contente ensuite
 * d'écouter les événements publiés par EventLogService pour diffuser aux
 * bonnes salles — jamais l'inverse. L'identité vient du handshake
 * (`socket.data.user`, résolue côté serveur), jamais du contenu d'un
 * message.
 *
 * Authentification : le navigateur envoie le cookie de session (JWT signé)
 * avec la requête de handshake ; il est vérifié par `SessionService` et
 * le rôle est relu en base. Sans session valide, la connexion est coupée.
 * Pas d'option `cors` : seul le frontend, servi sur la même origine, se
 * connecte.
 */
@WebSocketGateway()
export class RealtimeGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(RealtimeGateway.name);

  constructor(
    private readonly sessions: SessionService,
    private readonly orderService: OrderService,
    private readonly chatService: ChatService,
    private readonly orderAuth: OrderAuthorizationService,
  ) {}

  /**
   * Authentification en middleware, avant que la connexion soit acceptée :
   * un client sans session reçoit `connect_error` et n'est jamais connecté,
   * et `socket.data.user` est garanti dès le premier message (un
   * `handleConnection` asynchrone laisserait passer des messages avant la fin
   * de la vérification).
   */
  afterInit(server: Server) {
    server.use((socket, next) => {
      this.sessions
        .authenticate(socket.handshake.headers.cookie)
        .then((user) => {
          if (!user) {
            next(new Error('unauthorized'));
            return;
          }
          socket.data.user = user;
          next();
        })
        .catch(() => next(new Error('unauthorized')));
    });
  }

  handleConnection(socket: Socket) {
    const user = this.requireUser(socket);
    if (!user) {
      socket.disconnect(true);
      return;
    }

    socket.join(ROOM_MAIN);
    socket.join(channelRoom(GENERAL_CHANNEL));
    if (user.role === 'cook' || user.role === 'manager') {
      socket.join(ROOM_KITCHEN);
    }
    if (user.role === 'waiter' || user.role === 'manager') {
      socket.join(ROOM_SERVICE);
    }

    this.logger.log(`${user.name} (${user.role}) connecté — ${socket.id}`);
  }

  handleDisconnect(socket: Socket) {
    const user = socket.data.user as {name: string} | undefined;
    if (user) {
      this.logger.log(`${user.name} déconnecté — ${socket.id}`);
    }
  }

  // --- Commandes reçues des clients -------------------------------------

  @SubscribeMessage('order:create')
  async onOrderCreate(
    @ConnectedSocket() socket: Socket,
    @MessageBody() body: unknown,
  ): Promise<Ack> {
    const user = this.requireUser(socket);
    if (!user || !this.orderAuth.canCreate(user.role)) {
      return {accepted: false, errorCode: 'forbidden'};
    }

    const parsed = orderCreateCommandSchema.safeParse(body);
    if (!parsed.success) {
      return {accepted: false, errorCode: 'invalid_payload'};
    }

    try {
      const order = await this.orderService.create({
        ...parsed.data,
        waiterId: user.id,
      });
      return {accepted: true, orderId: order.id, clientOrderId: parsed.data.clientOrderId};
    } catch (error: any) {
      if (error?.status === 400) {
        return {accepted: false, errorCode: 'invalid_payload'};
      }
      this.logger.error('order:create a échoué', error as Error);
      return {accepted: false, errorCode: 'server_error'};
    }
  }

  @SubscribeMessage('order:status:update')
  async onOrderStatusUpdate(
    @ConnectedSocket() socket: Socket,
    @MessageBody() body: unknown,
  ): Promise<Ack> {
    const user = this.requireUser(socket);
    const parsed = orderStatusUpdateCommandSchema.safeParse(body);

    if (!user || !parsed.success) {
      return {accepted: false, errorCode: !user ? 'forbidden' : 'invalid_payload'};
    }

    if (!this.orderAuth.canUpdateStatus(user.role, parsed.data.requestedStatus, parsed.data.expectedStatus)) {
      return {accepted: false, errorCode: 'forbidden'};
    }

    try {
      await this.orderService.updateStatus(
        parsed.data.orderId,
        parsed.data.expectedStatus,
        parsed.data.requestedStatus,
      );
      return {accepted: true};
    } catch (error: any) {
      const errorCode =
        error?.status === 409
          ? 'conflict'
          : error?.status === 422
            ? 'invalid_transition'
            : error?.status === 404
              ? 'not_found'
              : 'server_error';
      return {accepted: false, errorCode};
    }
  }

  @SubscribeMessage('chat:message:create')
  async onChatMessageCreate(
    @ConnectedSocket() socket: Socket,
    @MessageBody() body: unknown,
  ): Promise<Ack> {
    const user = this.requireUser(socket);
    if (!user) {
      return {accepted: false, errorCode: 'forbidden'};
    }

    const parsed = chatMessageCreateCommandSchema.safeParse(body);
    if (!parsed.success) {
      return {accepted: false, errorCode: 'invalid_payload'};
    }

    try {
      if (!(await this.chatService.channelExists(parsed.data.channelId))) {
        return {accepted: false, errorCode: 'unknown_channel'};
      }
      await this.chatService.postMessage({
        channelId: parsed.data.channelId,
        authorId: user.id,
        content: parsed.data.content,
      });
      return {accepted: true, clientMessageId: parsed.data.clientMessageId};
    } catch (error) {
      this.logger.error('chat:message:create a échoué', error as Error);
      return {accepted: false, errorCode: 'server_error'};
    }
  }

  @SubscribeMessage('chat:channel:join')
  async onChannelJoin(
    @ConnectedSocket() socket: Socket,
    @MessageBody() body: unknown,
  ): Promise<Ack> {
    const user = this.requireUser(socket);
    const channelId = (body as {channelId?: unknown})?.channelId;

    if (!user || typeof channelId !== 'string' || !channelId) {
      return {accepted: false, errorCode: !user ? 'forbidden' : 'invalid_payload'};
    }

    if (!(await this.chatService.channelExists(channelId))) {
      return {accepted: false, errorCode: 'unknown_channel'};
    }

    socket.join(channelRoom(channelId));
    return {accepted: true};
  }

  // --- Diffusion des événements métier vers les bonnes salles -----------

  @OnEvent('order_created')
  handleOrderCreated(envelope: unknown) {
    this.server.to(ROOM_MAIN).emit('order:created', envelope);
  }

  @OnEvent('order_status_updated')
  handleOrderStatusUpdated(envelope: unknown) {
    this.server.to(ROOM_MAIN).emit('order:status-updated', envelope);
  }

  /** Jumeau numérique de la salle : état complet de la table après chaque action. */
  @OnEvent('table_updated')
  handleTableUpdated(envelope: unknown) {
    this.server.to(ROOM_MAIN).emit('table:updated', envelope);
  }

  @OnEvent('chat_message_created')
  handleChatMessageCreated(envelope: {channelId: string}) {
    // Diffusé à toute l'équipe (pas seulement au canal ouvert) : les compteurs
    // de non-lus de toutes les conversations se mettent à jour en direct.
    this.server.to(ROOM_MAIN).emit('chat:message:created', envelope);
  }

  // --- Autorisations -------------------------------------------------

  private requireUser(socket: Socket) {
    return socket.data.user as {id: string; name: string; role: UserRole} | undefined;
  }
}
