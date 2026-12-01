import {DOCUMENT} from '@angular/common';
import {signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import type {SessionUser} from '@resto/shared';
import {FakeSocket} from '../../../testing/fake-socket';
import {AuthService} from './auth.service';
import {ChatApiService} from './chat-api.service';
import {ChatSocketService} from './chat-socket.service';

vi.mock('socket.io-client', () => ({io: () => FakeSocket.create()}));

const BOB: SessionUser = {id: 'seed-waiter', name: 'Bob Waiter', role: 'waiter'};
const CHLOE_ID = 'seed-cook';

let eventId = 0;
const message = (channelId: string, authorId: string, content = 'Table 7 prête', id = `m${++eventId}`) => ({
  eventId,
  messageId: id,
  channelId,
  authorId,
  content,
  createdAt: new Date().toISOString(),
});

describe('ChatSocketService', () => {
  let user: ReturnType<typeof signal<SessionUser | null>>;
  let chatApi: {
    summary: ReturnType<typeof vi.fn>;
    history: ReturnType<typeof vi.fn>;
    markRead: ReturnType<typeof vi.fn>;
  };
  let auth: {user: typeof user; recoverSession: ReturnType<typeof vi.fn>};

  function create() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {provide: AuthService, useValue: auth},
        {provide: ChatApiService, useValue: chatApi},
      ],
    });
    const service = TestBed.inject(ChatSocketService);
    TestBed.tick(); // exécute les effects (connexion selon la session)
    return service;
  }

  /** Service connecté, avec un socket ouvert. */
  async function connected() {
    const service = create();
    const socket = FakeSocket.last();
    socket.simulateConnect();
    await vi.waitFor(() => expect(chatApi.summary).toHaveBeenCalled());
    return {service, socket};
  }

  beforeEach(() => {
    FakeSocket.reset();
    user = signal<SessionUser | null>(BOB);
    auth = {user, recoverSession: vi.fn().mockResolvedValue(true)};
    chatApi = {
      summary: vi.fn().mockResolvedValue([]),
      history: vi.fn().mockResolvedValue([]),
      markRead: vi.fn().mockResolvedValue({}),
    };
  });

  afterEach(() => vi.useRealTimers());

  describe('connexion', () => {
    it('se connecte quand un utilisateur est en session, se déconnecte à la sortie', () => {
      const service = create();
      expect(FakeSocket.instances).toHaveLength(1);

      user.set(null);
      TestBed.tick();

      expect(FakeSocket.last().closed).toBe(true);
      expect(service.connected()).toBe(false);
    });

    it('ne se connecte pas sans session', () => {
      user.set(null);
      create();
      expect(FakeSocket.instances).toHaveLength(0);
    });

    it('à la connexion, rattrape le résumé des conversations', async () => {
      chatApi.summary.mockResolvedValue([{channelId: 'general', unread: 2, lastMessage: null}]);
      const {service} = await connected();

      expect(service.connected()).toBe(true);
      await vi.waitFor(() => expect(service.totalUnread()).toBe(2));
    });

    it('handshake refusé : refresh de session puis reconnexion', async () => {
      create();
      const socket = FakeSocket.last();

      socket.serverEmit('connect_error', new Error('unauthorized'));

      await vi.waitFor(() => expect(socket.connectCalls).toBe(1));
      expect(auth.recoverSession).toHaveBeenCalledTimes(1);
    });

    it('signale chaque événement de commande (liste des canaux à rafraîchir)', async () => {
      const {service, socket} = await connected();

      socket.serverEmit('order:created', {});
      socket.serverEmit('order:status-updated', {});

      expect(service.orderChanges()).toBe(2);
    });
  });

  describe('non-lus', () => {
    it("compte les messages des autres sur un canal fermé et l'affiche dans le titre", async () => {
      const {service, socket} = await connected();
      const document = TestBed.inject(DOCUMENT);
      document.title = "Chat d'équipe · KitchUp";

      socket.serverEmit('chat:message:created', message('general', CHLOE_ID));
      socket.serverEmit('chat:message:created', message('order-o1', CHLOE_ID));
      TestBed.tick();

      expect(service.totalUnread()).toBe(2);
      expect(service.summaries()['general'].lastMessage?.content).toBe('Table 7 prête');
      expect(document.title).toBe("(2) Chat d'équipe · KitchUp");
    });

    it('ne compte pas ses propres messages', async () => {
      const {service, socket} = await connected();

      socket.serverEmit('chat:message:created', message('general', BOB.id));

      expect(service.totalUnread()).toBe(0);
    });

    it('ignore un message qui ne respecte pas le contrat', async () => {
      const {service, socket} = await connected();

      socket.serverEmit('chat:message:created', {channelId: 'general'});

      expect(service.summaries()).toEqual({});
    });
  });

  describe('canal ouvert', () => {
    it("charge l'historique, rejoint le canal et le marque lu (requête regroupée)", async () => {
      vi.useFakeTimers();
      const history = [{id: 'h1', channelId: 'general', authorId: CHLOE_ID, content: 'Bonjour', createdAt: new Date()}];
      chatApi.history.mockResolvedValue(history);
      const service = create();
      const socket = FakeSocket.last();
      socket.simulateConnect();

      await service.joinChannel('general');
      await service.joinChannel('general');
      await vi.advanceTimersByTimeAsync(400);

      expect(service.messages()).toEqual(history);
      expect(socket.lastEmitted('chat:channel:join')?.payload).toEqual({channelId: 'general'});
      expect(chatApi.markRead).toHaveBeenCalledTimes(1);
      expect(chatApi.markRead).toHaveBeenCalledWith('general');
    });

    it('affiche les nouveaux messages sans doublon et sans les compter non lus', async () => {
      const {service, socket} = await connected();
      await service.joinChannel('general');

      const msg = message('general', CHLOE_ID, 'Il manque une assiette');
      socket.serverEmit('chat:message:created', msg);
      socket.serverEmit('chat:message:created', msg);

      expect(service.messages().map((m) => m.content)).toEqual(['Il manque une assiette']);
      expect(service.totalUnread()).toBe(0);
    });

    it('après leaveChannel, les messages redeviennent non lus', async () => {
      const {service, socket} = await connected();
      await service.joinChannel('general');

      service.leaveChannel();
      socket.serverEmit('chat:message:created', message('general', CHLOE_ID));

      expect(service.messages()).toEqual([]);
      expect(service.totalUnread()).toBe(1);
    });
  });

  describe('envoi', () => {
    async function inChannel() {
      const ctx = await connected();
      await ctx.service.joinChannel('general');
      return ctx;
    }

    it('renvoie null quand le serveur accuse réception', async () => {
      const {service, socket} = await inChannel();

      const result = service.send('Table 7 prête');
      const sent = socket.lastEmitted('chat:message:create')!;
      sent.ack!(null, {accepted: true});

      await expect(result).resolves.toBeNull();
      expect(sent.payload).toMatchObject({channelId: 'general', content: 'Table 7 prête'});
    });

    it.each([
      ['invalid_payload', 'Message invalide : 1000 caractères maximum.'],
      ['forbidden', 'Session expirée, reconnectez-vous.'],
      ['code_inconnu', 'Message refusé par le serveur.'],
    ])('traduit le refus %s', async (errorCode, expected) => {
      const {service, socket} = await inChannel();

      const result = service.send('x');
      socket.lastEmitted('chat:message:create')!.ack!(null, {accepted: false, errorCode});

      await expect(result).resolves.toBe(expected);
    });

    it("signale l'absence de réponse du serveur (timeout)", async () => {
      const {service, socket} = await inChannel();

      const result = service.send('x');
      socket.lastEmitted('chat:message:create')!.ack!(new Error('timeout'));

      await expect(result).resolves.toBe("Le serveur n'a pas répondu, message non envoyé.");
    });

    it('refuse sans rien émettre si le chat est déconnecté', async () => {
      const {service, socket} = await inChannel();
      socket.simulateDisconnect();

      await expect(service.send('x')).resolves.toBe('Chat déconnecté, réessayez dans un instant.');
      expect(socket.lastEmitted('chat:message:create')).toBeUndefined();
    });

    it("n'envoie pas un message vide", async () => {
      const {service, socket} = await inChannel();

      await expect(service.send('   ')).resolves.toBeNull();
      expect(socket.lastEmitted('chat:message:create')).toBeUndefined();
    });
  });
});
