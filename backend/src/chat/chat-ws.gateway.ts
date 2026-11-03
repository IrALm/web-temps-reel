import {Injectable, Logger, type OnModuleInit} from '@nestjs/common';
import {EventEmitter2} from '@nestjs/event-emitter';
import {chatMessageCreateCommandSchema} from '@resto/shared';
import {WebSocket, WebSocketServer} from 'ws';
import type {AuthenticatedUser} from '../auth/auth.service.js';
import {WsUpgradeRouter} from '../realtime/ws-upgrade.router.js';
import {ChatService} from './chat.service.js';

const WS_PATH = '/ws/chat';
const CREATED_EVENT_TYPE = 'chat:message:created';

/**
 * Chat en WebSocket natif (paquet `ws`, sans Socket.IO) — branché
 * directement sur le serveur HTTP existant de Nest.
 *
 * - l'auteur est l'utilisateur de la session, vérifiée par `WsUpgradeRouter`
 *   avant l'upgrade — jamais une valeur fournie par le client ;
 * - la diffusion ne réagit pas directement à l'écriture WS elle-même mais à
 *   l'événement `chat:message:created` publié par `EventLogService` : ainsi
 *   un message créé par un autre transport (REST, plus tard Socket.IO) est
 *   lui aussi diffusé à tous les clients WS connectés.
 */
@Injectable()
export class ChatWsGateway implements OnModuleInit {
  private readonly logger = new Logger(ChatWsGateway.name);
  private readonly clients = new Set<WebSocket>();

  constructor(
    private readonly wsUpgradeRouter: WsUpgradeRouter,
    private readonly chatService: ChatService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  onModuleInit() {
    const wss = new WebSocketServer({noServer: true});
    this.wsUpgradeRouter.register(WS_PATH, wss);

    wss.on('connection', (socket: WebSocket, _request: unknown, user: AuthenticatedUser) => {
      this.clients.add(socket);
      this.logger.log(`Client WS connecté (${this.clients.size} au total)`);

      socket.on('close', () => {
        this.clients.delete(socket);
      });

      socket.on('message', (raw: Buffer) => {
        void this.handleMessage(socket, user, raw);
      });
    });

    this.eventEmitter.on('chat_message_created', (envelope: any) => {
      this.broadcast({
        type: CREATED_EVENT_TYPE,
        eventId: envelope.eventId,
        messageId: envelope.messageId,
        channelId: envelope.channelId,
        authorId: envelope.authorId,
        content: envelope.content,
        createdAt: envelope.createdAt,
      });
    });
  }

  private async handleMessage(
    socket: WebSocket,
    user: AuthenticatedUser,
    raw: Buffer,
  ) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw.toString());
    } catch {
      this.sendAck(socket, {accepted: false, errorCode: 'invalid_json'});
      return;
    }

    const result = chatMessageCreateCommandSchema.safeParse(parsed);
    if (!result.success) {
      this.sendAck(socket, {accepted: false, errorCode: 'invalid_payload'});
      return;
    }

    try {
      if (!(await this.chatService.channelExists(result.data.channelId))) {
        this.sendAck(socket, {accepted: false, errorCode: 'unknown_channel'});
        return;
      }
      await this.chatService.postMessage({
        channelId: result.data.channelId,
        authorId: user.id,
        content: result.data.content,
      });
      this.sendAck(socket, {
        accepted: true,
        clientMessageId: result.data.clientMessageId,
      });
    } catch (error) {
      this.logger.error('Échec de création du message', error as Error);
      this.sendAck(socket, {accepted: false, errorCode: 'server_error'});
    }
  }

  private sendAck(socket: WebSocket, ack: Record<string, unknown>) {
    if (socket.readyState === socket.OPEN) {
      socket.send(JSON.stringify(ack));
    }
  }

  private broadcast(data: unknown) {
    const payload = JSON.stringify(data);
    for (const client of this.clients) {
      if (client.readyState === client.OPEN) {
        client.send(payload);
      }
    }
  }
}
