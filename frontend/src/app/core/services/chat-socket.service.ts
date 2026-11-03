import {DOCUMENT, isPlatformBrowser} from '@angular/common';
import {Injectable, PLATFORM_ID, computed, effect, inject, signal} from '@angular/core';
import {NavigationEnd, Router} from '@angular/router';
import {io, type Socket} from 'socket.io-client';
import {chatMessageCreatedEventSchema} from '@resto/shared';
import {socketIoUrl} from '../config';
import {AuthService} from './auth.service';
import {ChatApiService, type ChannelSummary, type ChatMessageWithId} from './chat-api.service';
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
  /** Dernier message et non-lus par canal, tenus à jour en direct. */
  readonly summaries = signal<Record<string, ChannelSummary>>({});
  /** Total des messages non lus, tous canaux confondus (onglet Chat, titre de la page). */
  readonly totalUnread = computed(() =>
    Object.values(this.summaries()).reduce((n, s) => n + s.unread, 0),
  );

  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    if (!isPlatformBrowser(this.platformId)) return;
    // Connexion / déconnexion selon la session.
    effect(() => {
      if (this.authService.user()) {
        this.connect();
      } else {
        this.disconnect();
        this.summaries.set({});
      }
    });
    // « (3) Chat · KitchUp » dans l'onglet du navigateur.
    effect(() => this.applyTitle(this.totalUnread()));
    this.router.events.subscribe((e) => {
      if (e instanceof NavigationEnd) setTimeout(() => this.applyTitle(this.totalUnread()));
    });
    // Retour sur l'onglet : le canal ouvert est lu.
    this.document.addEventListener('visibilitychange', () => {
      if (!this.document.hidden && this.currentChannel) this.markRead(this.currentChannel);
    });
  }

  private applyTitle(unread: number): void {
    const base = this.document.title.replace(/^\(\d+\)\s/, '');
    this.document.title = unread > 0 ? `(${unread}) ${base}` : base;
  }

  /** Recharge le résumé des conversations depuis le serveur. */
  async refreshSummary(): Promise<void> {
    try {
      const list = await this.chatApi.summary();
      const map: Record<string, ChannelSummary> = {};
      for (const s of list) map[s.channelId] = s;
      // Le canal ouvert et visible est considéré comme lu.
      if (this.currentChannel && map[this.currentChannel] && !this.document.hidden) {
        map[this.currentChannel] = {...map[this.currentChannel], unread: 0};
      }
      this.summaries.set(map);
    } catch {
      /* hors ligne : on garde l'état courant */
    }
  }

  /** Marque un canal lu, côté écran tout de suite et côté serveur (regroupé). */
  private markRead(channelId: string): void {
    this.summaries.update((m) => (m[channelId]?.unread ? {...m, [channelId]: {...m[channelId], unread: 0}} : m));
    if (this.readTimer) clearTimeout(this.readTimer);
    this.readTimer = setTimeout(() => void this.chatApi.markRead(channelId).catch(() => {}), 400);
  }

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
      // (Re)connexion : on rattrape les messages arrivés pendant la coupure.
      void this.refreshSummary();
      if (this.currentChannel) void this.joinChannel(this.currentChannel);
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
      if (!parsed.success) {
        return;
      }
      const msg = parsed.data;
      const mine = msg.authorId === this.authService.user()?.id;
      const open = msg.channelId === this.currentChannel;
      // Résumé de la conversation : aperçu et compteur de non-lus.
      this.summaries.update((m) => {
        const prev = m[msg.channelId];
        const counts = !mine && !(open && !this.document.hidden);
        return {
          ...m,
          [msg.channelId]: {
            channelId: msg.channelId,
            unread: (prev?.unread ?? 0) + (counts ? 1 : 0),
            lastMessage: {authorId: msg.authorId, content: msg.content, createdAt: msg.createdAt},
          },
        };
      });
      if (!open) {
        return;
      }
      if (!mine && !this.document.hidden) this.markRead(msg.channelId);
      const latencyMs = Math.max(0, Date.now() - msg.createdAt.getTime());
      this.monitor.record({
        strategy: 'chat',
        kind: 'event',
        label: 'chat:message:created',
        latencyMs,
        status: 'push',
      });
      this.messages.update((list) =>
        list.some((x) => x.id === msg.messageId)
          ? list
          : [
              ...list,
              {
                id: msg.messageId,
                channelId: msg.channelId,
                authorId: msg.authorId,
                content: msg.content,
                createdAt: msg.createdAt,
              },
            ],
      );
    });
  }

  async joinChannel(channelId: string): Promise<void> {
    this.connect();
    if (this.currentChannel !== channelId) this.messages.set([]);
    this.currentChannel = channelId;
    this.markRead(channelId);
    this.messages.set(await this.chatApi.history(channelId));
    this.socket?.emit('chat:channel:join', {channelId});
  }

  /** On quitte l'écran de conversation : les nouveaux messages redeviennent non lus. */
  leaveChannel(): void {
    this.currentChannel = null;
    this.messages.set([]);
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
