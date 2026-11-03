import {isPlatformBrowser} from '@angular/common';
import {Injectable, PLATFORM_ID, inject, signal} from '@angular/core';
import {io, type Socket} from 'socket.io-client';
import {chatMessageCreatedEventSchema} from '@resto/shared';
import {socketIoUrl} from '../config';
import {AuthService} from './auth.service';
import {ChatApiService, type ChatMessageWithId} from './chat-api.service';
import {NetworkMonitorService} from './network-monitor.service';

/**
 * Chat d'équipe — toujours sur Socket.IO, indépendamment du mode choisi
 * pour le tableau de commandes (le sélecteur de mode ne concerne que la
 * réception des mises à jour de commandes, voir RealtimeOrdersService).
 */
/** Libellés des codes d'erreur renvoyés par le serveur dans l'accusé de réception. */
const CHAT_ERRORS: Record<string, string> = {
  invalid_payload: 'Message invalide : 1000 caractères maximum.',
  unknown_channel: "Ce canal n'existe plus.",
  forbidden: 'Session expirée, reconnectez-vous.',
  server_error: 'Erreur du serveur, message non envoyé.',
};

@Injectable({providedIn: 'root'})
export class ChatSocketService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly authService = inject(AuthService);
  private readonly chatApi = inject(ChatApiService);
  private readonly monitor = inject(NetworkMonitorService);

  readonly messages = signal<ChatMessageWithId[]>([]);
  readonly connected = signal(false);
  /** Incrémenté à chaque création / changement de statut de commande : la
   * liste des canaux `order-<id>` dépend des commandes existantes. */
  readonly orderChanges = signal(0);

  private socket: Socket | null = null;
  private currentChannel: string | null = null;
  private nextLocalId = 1;

  connect(): void {
    if (this.socket || !isPlatformBrowser(this.platformId)) {
      return;
    }
    if (!this.authService.user()) {
      return;
    }

    // Le cookie de session accompagne le handshake (même origine).
    const socket = io(socketIoUrl());
    this.socket = socket;

    socket.on('connect', () => {
      this.connected.set(true);
      this.monitor.record({
        strategy: 'chat',
        kind: 'lifecycle',
        label: 'chat connecté',
        latencyMs: null,
        status: 'open',
      });
    });
    // Handshake refusé (token d'accès expiré) : refresh puis nouvelle tentative.
    socket.on('connect_error', (error) => {
      if (error.message === 'unauthorized') {
        void this.authService.recoverSession().then((ok) => ok && socket.connect());
      }
    });
    socket.on('disconnect', () => {
      this.connected.set(false);
      this.monitor.record({
        strategy: 'chat',
        kind: 'lifecycle',
        label: 'chat déconnecté',
        latencyMs: null,
        status: 'closed',
      });
    });
    // Le socket est dans la salle restaurant:main : il reçoit aussi les
    // événements de commande, utilisés ici seulement pour rafraîchir les canaux.
    const bumpOrders = () => this.orderChanges.update((n) => n + 1);
    socket.on('order:created', bumpOrders);
    socket.on('order:status-updated', bumpOrders);

    socket.on('chat:message:created', (raw: unknown) => {
      const parsed = chatMessageCreatedEventSchema.safeParse(raw);
      if (!parsed.success || parsed.data.channelId !== this.currentChannel) {
        return;
      }
      const latencyMs = Math.max(0, Date.now() - parsed.data.createdAt.getTime());
      this.monitor.record({
        strategy: 'chat',
        kind: 'event',
        label: 'chat:message:created',
        latencyMs,
        status: 'push',
      });
      this.messages.update((list) => [
        ...list,
        {
          id: parsed.data.messageId,
          channelId: parsed.data.channelId,
          authorId: parsed.data.authorId,
          content: parsed.data.content,
          createdAt: parsed.data.createdAt,
        },
      ]);
    });
  }

  async joinChannel(channelId: string): Promise<void> {
    this.connect();
    this.currentChannel = channelId;
    this.messages.set(await this.chatApi.history(channelId));
    this.socket?.emit('chat:channel:join', {channelId});
  }

  /**
   * Envoie un message et attend l'accusé de réception du serveur. Renvoie
   * `null` si le message est accepté, sinon un message d'erreur à afficher.
   */
  send(content: string): Promise<string | null> {
    const socket = this.socket;
    if (!socket || !this.currentChannel || !content.trim()) {
      return Promise.resolve(null);
    }
    if (!socket.connected) {
      return Promise.resolve('Chat déconnecté, réessayez dans un instant.');
    }
    return new Promise((resolve) => {
      socket
        .timeout(5000)
        .emit(
          'chat:message:create',
          {
            type: 'chat:message:create',
            clientMessageId: `local-${this.nextLocalId++}`,
            channelId: this.currentChannel,
            content,
          },
          (err: Error | null, ack?: {accepted: boolean; errorCode?: string}) => {
            if (err) {
              resolve("Le serveur n'a pas répondu, message non envoyé.");
            } else if (ack?.accepted) {
              resolve(null);
            } else {
              resolve(CHAT_ERRORS[ack?.errorCode ?? ''] ?? 'Message refusé par le serveur.');
            }
          },
        );
    });
  }

  disconnect(): void {
    this.socket?.close();
    this.socket = null;
    this.currentChannel = null;
    this.connected.set(false);
  }
}
