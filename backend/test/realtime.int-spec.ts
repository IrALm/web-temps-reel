import http from 'node:http';
import type {NestExpressApplication} from '@nestjs/platform-express';
import {
  chatMessageCreatedEventSchema,
  orderCreatedEventSchema,
  orderStatusUpdatedEventSchema,
  tableUpdatedEventSchema,
} from '@resto/shared';
// Client Socket.IO : dépendance du frontend, installée à la racine du monorepo.
import {io, type Socket} from 'socket.io-client';
import request from 'supertest';
import WebSocket from 'ws';
import {PrismaService} from '../src/prisma/prisma.service.js';
import {
  type Role,
  type TestSession,
  MENU,
  createOrder,
  createTestApp,
  listen,
  resetTable,
  sessionFor,
  sessions,
} from './helpers/app.js';

const TIMEOUT = 5_000;

/** Attend un message qui satisfait le prédicat (les événements sont diffusés à toute l'équipe). */
function waitForEvent<T = any>(
  on: (handler: (data: T) => void) => void,
  off: (handler: (data: T) => void) => void,
  match: (data: T) => boolean,
  label: string,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off(handler);
      reject(new Error(`Pas reçu : ${label}`));
    }, TIMEOUT);
    const handler = (data: T) => {
      if (!match(data)) return;
      clearTimeout(timer);
      off(handler);
      resolve(data);
    };
    on(handler);
  });
}

describe('Temps réel', () => {
  let app: NestExpressApplication;
  let base: string;
  let as: Record<Role, TestSession>;
  let cursor: () => Promise<number>;
  const opened: {close(): void}[] = [];

  beforeAll(async () => {
    app = await createTestApp();
    base = await listen(app);
    as = await sessions(app);
    const prisma = app.get(PrismaService);
    cursor = async () => (await prisma.event.aggregate({_max: {id: true}}))._max.id ?? 0;
  });

  afterEach(() => {
    while (opened.length) opened.pop()!.close();
  });

  afterAll(async () => {
    await app.close();
  });

  // ----------------------------------------------------------------- Socket.IO

  describe('Socket.IO', () => {
    function connect(cookie?: string): Socket {
      const socket = io(base, {
        transports: ['websocket'],
        extraHeaders: cookie ? {Cookie: cookie} : {},
        reconnection: false,
        forceNew: true,
      });
      opened.push(socket);
      return socket;
    }

    async function connected(role: Role): Promise<Socket> {
      const socket = connect(as[role].cookie);
      await new Promise<void>((resolve, reject) => {
        socket.once('connect', () => resolve());
        socket.once('connect_error', reject);
      });
      return socket;
    }

    const next = <T = any>(socket: Socket, event: string, match: (data: T) => boolean) =>
      waitForEvent<T>(
        (h) => socket.on(event, h as any),
        (h) => socket.off(event, h as any),
        match,
        event,
      );

    it('refuse le handshake sans session (connect_error « unauthorized »)', async () => {
      const socket = connect();

      const error = await new Promise<Error>((resolve) => socket.once('connect_error', resolve));

      expect(error.message).toBe('unauthorized');
      expect(socket.connected).toBe(false);
    });

    it('refuse une session révoquée par la déconnexion', async () => {
      const session = await sessionFor(app, 'waiter');
      await request(app.getHttpServer()).post('/api/auth/logout').set('Cookie', session.cookie).expect(204);

      const error = await new Promise<Error>((resolve) => connect(session.cookie).once('connect_error', resolve));
      expect(error.message).toBe('unauthorized');
    });

    it('pousse à la cuisine une commande créée par REST (contrat partagé)', async () => {
      const cook = await connected('cook');
      const received = next(cook, 'order:created', () => true);

      const order = await createOrder(app, as.waiter, 23);
      const event = await received;

      const parsed = orderCreatedEventSchema.parse(event);
      expect(parsed).toMatchObject({orderId: order.id, tableNumber: 23, waiterId: 'seed-waiter', status: 'pending'});
    });

    it('crée une commande par message, avec accusé de réception', async () => {
      const waiter = await connected('waiter');
      const cook = await connected('cook');

      const pushed = next<{tableNumber: number; orderId: string}>(cook, 'order:created', (e) => e.tableNumber === 24);
      const ack = await waiter.timeout(TIMEOUT).emitWithAck('order:create', {
        tableNumber: 24,
        clientOrderId: 'local-1',
        items: [{menuItemId: MENU.salad, quantity: 2}],
      });

      expect(ack).toMatchObject({accepted: true, clientOrderId: 'local-1'});
      expect((await pushed).orderId).toBe(ack.orderId);
    });

    it.each([
      ['cook', {tableNumber: 24, items: [{menuItemId: MENU.salad, quantity: 1}]}, 'forbidden'],
      ['waiter', {tableNumber: 24, items: []}, 'invalid_payload'],
      ['waiter', {tableNumber: 24, items: [{menuItemId: 'plat-fantome', quantity: 1}]}, 'invalid_payload'],
    ] as const)('order:create refusé (%s) → %s', async (role, payload, errorCode) => {
      const socket = await connected(role);

      const ack = await socket.timeout(TIMEOUT).emitWithAck('order:create', payload);

      expect(ack).toEqual({accepted: false, errorCode});
    });

    it('change un statut par message et le diffuse au serveur', async () => {
      const order = await createOrder(app, as.waiter, 23);
      const cook = await connected('cook');
      const waiter = await connected('waiter');

      const pushed = next(waiter, 'order:status-updated', (e: {orderId: string}) => e.orderId === order.id);
      const ack = await cook.timeout(TIMEOUT).emitWithAck('order:status:update', {
        orderId: order.id,
        expectedStatus: 'pending',
        requestedStatus: 'in_preparation',
      });

      expect(ack).toEqual({accepted: true});
      expect(orderStatusUpdatedEventSchema.parse(await pushed)).toMatchObject({
        previousStatus: 'pending',
        status: 'in_preparation',
      });
    });

    it.each([
      ['conflict', 'in_preparation', 'ready', 'cook'],
      ['forbidden', 'pending', 'cancelled', 'cook'],
      ['invalid_transition', 'pending', 'served', 'manager'],
    ] as const)('order:status:update → %s', async (errorCode, expectedStatus, requestedStatus, role) => {
      const order = await createOrder(app, as.waiter, 23);
      const socket = await connected(role);

      const ack = await socket
        .timeout(TIMEOUT)
        .emitWithAck('order:status:update', {orderId: order.id, expectedStatus, requestedStatus});

      expect(ack).toEqual({accepted: false, errorCode});
    });

    it('order:status:update sur une commande inconnue → not_found', async () => {
      const socket = await connected('manager');
      const ack = await socket.timeout(TIMEOUT).emitWithAck('order:status:update', {
        orderId: 'inconnue',
        expectedStatus: 'pending',
        requestedStatus: 'cancelled',
      });
      expect(ack).toEqual({accepted: false, errorCode: 'not_found'});
    });

    it('diffuse les messages du chat à toute l’équipe', async () => {
      const waiter = await connected('waiter');
      const cook = await connected('cook');
      const content = `Il manque une assiette ${Date.now()}`;

      const pushed = next(cook, 'chat:message:created', (e: {content: string}) => e.content === content);
      const ack = await waiter.timeout(TIMEOUT).emitWithAck('chat:message:create', {
        type: 'chat:message:create',
        clientMessageId: 'c1',
        channelId: 'restaurant-general',
        content,
      });

      expect(ack).toEqual({accepted: true, clientMessageId: 'c1'});
      expect(chatMessageCreatedEventSchema.parse(await pushed)).toMatchObject({
        authorId: 'seed-waiter',
        channelId: 'restaurant-general',
      });
    });

    it.each([
      ['restaurant-general', {accepted: true}],
      ['salon-secret', {accepted: false, errorCode: 'unknown_channel'}],
      ['', {accepted: false, errorCode: 'invalid_payload'}],
    ])('chat:channel:join « %s »', async (channelId, expected) => {
      const socket = await connected('cook');
      const ack = await socket.timeout(TIMEOUT).emitWithAck('chat:channel:join', {channelId});
      expect(ack).toEqual(expected);
    });

    it('rejoint le canal d’une commande existante', async () => {
      const order = await createOrder(app, as.waiter, 23);
      const socket = await connected('cook');
      const ack = await socket.timeout(TIMEOUT).emitWithAck('chat:channel:join', {channelId: `order-${order.id}`});
      expect(ack).toEqual({accepted: true});
    });

    it('order:status:update mal formé → invalid_payload', async () => {
      const socket = await connected('manager');
      const ack = await socket.timeout(TIMEOUT).emitWithAck('order:status:update', {orderId: 'x'});
      expect(ack).toEqual({accepted: false, errorCode: 'invalid_payload'});
    });

    it('chat:message:create mal formé → invalid_payload', async () => {
      const socket = await connected('waiter');
      const ack = await socket.timeout(TIMEOUT).emitWithAck('chat:message:create', {channelId: 'restaurant-general'});
      expect(ack).toEqual({accepted: false, errorCode: 'invalid_payload'});
    });

    it('refuse un message vers un canal inexistant', async () => {
      const waiter = await connected('waiter');
      const ack = await waiter.timeout(TIMEOUT).emitWithAck('chat:message:create', {
        type: 'chat:message:create',
        clientMessageId: 'c2',
        channelId: 'salon-secret',
        content: 'coucou',
      });
      expect(ack).toEqual({accepted: false, errorCode: 'unknown_channel'});
    });

    it('diffuse l’état complet d’une table après une action (jumeau numérique)', async () => {
      await resetTable(app, 28);
      const manager = await connected('manager');
      const pushed = next(manager, 'table:updated', (e: {number: number}) => e.number === 28);

      await request(app.getHttpServer())
        .post('/api/tables/28/seat')
        .set('Cookie', as.waiter.cookie)
        .send({guests: 2, expectedStatus: 'free'})
        .expect(200);

      expect(tableUpdatedEventSchema.parse(await pushed)).toMatchObject({
        status: 'occupied',
        guests: 2,
        action: 'seated',
      });
      await resetTable(app, 28);
    });
  });

  // ------------------------------------------------------------ WebSocket natif

  describe('WebSocket natif', () => {
    const wsUrl = (path: string) => base.replace('http', 'ws') + path;

    function open(path: string, cookie?: string): Promise<WebSocket> {
      const ws = new WebSocket(wsUrl(path), {headers: cookie ? {Cookie: cookie} : {}});
      opened.push(ws);
      return new Promise((resolve, reject) => {
        ws.once('open', () => resolve(ws));
        ws.once('unexpected-response', (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
        ws.once('error', reject);
      });
    }

    const nextMessage = <T = any>(ws: WebSocket, match: (data: T) => boolean, label: string) =>
      waitForEvent<T>(
        (h) => ws.on('message', (raw) => h(JSON.parse(raw.toString()))),
        () => ws.removeAllListeners('message'),
        match,
        label,
      );

    it('refuse l’upgrade sans session (401)', async () => {
      await expect(open('/ws/orders')).rejects.toThrow('HTTP 401');
    });

    it('coupe la connexion sur un chemin inconnu', async () => {
      await expect(open('/ws/inconnu', as.cook.cookie)).rejects.toThrow();
    });

    it('/ws/orders pousse les nouvelles commandes', async () => {
      const ws = await open(`/ws/orders?after=${await cursor()}`, as.cook.cookie);
      const pushed = nextMessage(
        ws,
        (m: {type: string; tableNumber?: number}) => m.type === 'order:created',
        'order:created',
      );

      const order = await createOrder(app, as.waiter, 23);

      expect(orderCreatedEventSchema.parse(await pushed).orderId).toBe(order.id);
    });

    it('/ws/orders rejoue à la connexion les événements manqués depuis le curseur', async () => {
      const before = await cursor();
      const order = await createOrder(app, as.waiter, 23);

      const ws = new WebSocket(wsUrl(`/ws/orders?after=${before}`), {headers: {Cookie: as.cook.cookie}});
      opened.push(ws);
      const replayed = await nextMessage(ws, (m: {orderId?: string}) => m.orderId === order.id, 'rattrapage');

      expect(replayed).toMatchObject({type: 'order:created', eventId: before + 1});
    });

    it('/ws/chat accepte un message, accuse réception et le diffuse', async () => {
      const ws = await open('/ws/chat', as.waiter.cookie);
      const content = `Allergie table 3 ${Date.now()}`;
      const received: any[] = [];
      const both = waitForEvent(
        (h) => ws.on('message', (raw) => h(JSON.parse(raw.toString()))),
        () => ws.removeAllListeners('message'),
        (m: any) => (received.push(m), received.some((x) => x.accepted) && received.some((x) => x.content === content)),
        'ack + diffusion',
      );

      ws.send(
        JSON.stringify({type: 'chat:message:create', clientMessageId: 'w1', channelId: 'restaurant-general', content}),
      );
      await both;

      expect(received.find((m) => 'accepted' in m)).toEqual({accepted: true, clientMessageId: 'w1'});
      expect(received.find((m) => m.content === content)).toMatchObject({authorId: 'seed-waiter'});
    });

    it('/ws/chat signale un JSON illisible', async () => {
      const ws = await open('/ws/chat', as.waiter.cookie);
      const ack = nextMessage(ws, (m: {errorCode?: string}) => !!m.errorCode, 'ack');

      ws.send('pas du json');

      expect(await ack).toEqual({accepted: false, errorCode: 'invalid_json'});
    });

    it.each([
      [{type: 'chat:message:create', clientMessageId: 'w2', channelId: 'restaurant-general'}, 'invalid_payload'],
      [
        {type: 'chat:message:create', clientMessageId: 'w3', channelId: 'salon-secret', content: 'coucou'},
        'unknown_channel',
      ],
    ])('/ws/chat refuse %j → %s', async (command, errorCode) => {
      const ws = await open('/ws/chat', as.waiter.cookie);
      const ack = nextMessage(ws, (m: {errorCode?: string}) => !!m.errorCode, 'ack');

      ws.send(JSON.stringify(command));

      expect(await ack).toEqual({accepted: false, errorCode});
    });
  });

  // ------------------------------------------------------ SSE et long polling

  describe('SSE', () => {
    /** Lit le flux SSE jusqu'au premier événement qui satisfait le prédicat. */
    function readSse(
      path: string,
      headers: Record<string, string>,
      match: (e: {event: string; id?: string; data: any}) => boolean,
    ) {
      return new Promise<{event: string; id?: string; data: any; contentType: string}>((resolve, reject) => {
        const req = http.get(base + path, {headers}, (res) => {
          let buffer = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => {
            buffer += chunk;
            let end: number;
            while ((end = buffer.indexOf('\n\n')) >= 0) {
              const block = buffer.slice(0, end);
              buffer = buffer.slice(end + 2);
              const fields = Object.fromEntries(
                block
                  .split('\n')
                  .map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()]),
              );
              const event = {event: fields.event, id: fields.id, data: fields.data ? JSON.parse(fields.data) : null};
              if (match(event)) {
                clearTimeout(timer);
                req.destroy();
                resolve({...event, contentType: String(res.headers['content-type'])});
              }
            }
          });
        });
        opened.push({close: () => req.destroy()});
        req.on('error', () => {});
        const timer = setTimeout(() => reject(new Error('Pas reçu : SSE')), TIMEOUT);
      });
    }

    it('pousse les événements nommés avec leur identifiant', async () => {
      const since = await cursor();
      const stream = readSse(
        `/api/orders/stream?after=${since}`,
        {Cookie: as.cook.cookie},
        (e) => e.event === 'order:created',
      );

      const order = await createOrder(app, as.waiter, 23);
      const event = await stream;

      expect(event.contentType).toMatch(/text\/event-stream/);
      expect(event.data.orderId).toBe(order.id);
      expect(Number(event.id)).toBe(event.data.eventId);
    });

    it('reprend après Last-Event-ID (reconnexion d’EventSource)', async () => {
      const since = await cursor();
      const order = await createOrder(app, as.waiter, 23);

      const event = await readSse(
        '/api/orders/stream',
        {Cookie: as.cook.cookie, 'Last-Event-ID': String(since)},
        (e) => e.data?.orderId === order.id,
      );

      expect(event.event).toBe('order:created');
    });
  });

  describe('Long polling', () => {
    it('garde la requête ouverte jusqu’au prochain événement', async () => {
      const since = await cursor();
      const started = Date.now();
      const poll = request(app.getHttpServer())
        .get(`/api/orders/updates?after=${since}`)
        .set('Cookie', as.cook.cookie)
        .then((r) => r);

      await new Promise((r) => setTimeout(r, 300));
      const order = await createOrder(app, as.waiter, 23);
      const res = await poll;

      expect(res.status).toBe(200);
      expect(Date.now() - started).toBeGreaterThanOrEqual(300);
      expect(res.body).toHaveLength(1);
      expect(res.body[0]).toMatchObject({orderId: order.id, eventId: since + 1});
    });

    it('répond tout de suite s’il y a déjà des événements manqués', async () => {
      const since = await cursor();
      await createOrder(app, as.waiter, 23);
      await createOrder(app, as.waiter, 23);

      const res = await request(app.getHttpServer())
        .get(`/api/orders/updates?after=${since}`)
        .set('Cookie', as.cook.cookie)
        .expect(200);

      expect(res.body.map((e: {eventId: number}) => e.eventId)).toEqual([since + 1, since + 2]);
    });
  });
});
