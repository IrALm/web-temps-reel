import type {NestExpressApplication} from '@nestjs/platform-express';
import {orderCreatedEventSchema} from '@resto/shared';
import request from 'supertest';
import {PrismaService} from '../src/prisma/prisma.service.js';
import {type Role, type TestSession, MENU, createOrder, createTestApp, sessions} from './helpers/app.js';

describe('Commandes', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let as: Record<Role, TestSession>;
  const http = () => request(app.getHttpServer());
  const patch = (role: Role, id: string, expectedStatus: string, requestedStatus: string) =>
    http().patch(`/api/orders/${id}/status`).set('Cookie', as[role].cookie).send({expectedStatus, requestedStatus});

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    as = await sessions(app);
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('POST /api/orders', () => {
    it('crée la commande au nom du serveur connecté, jamais de celui fourni dans le corps', async () => {
      const res = await http()
        .post('/api/orders')
        .set('Cookie', as.waiter.cookie)
        .send({
          tableNumber: 12,
          waiterId: 'seed-manager', // ignoré
          items: [
            {menuItemId: MENU.burger, quantity: 2, constraints: ['sans oignon']},
            {menuItemId: MENU.salad, quantity: 1},
          ],
        })
        .expect(201);

      expect(res.body).toMatchObject({tableNumber: 12, waiterId: 'seed-waiter', status: 'pending'});
      const saved = await prisma.order.findUniqueOrThrow({where: {id: res.body.id}, include: {items: true}});
      expect(saved.waiterId).toBe('seed-waiter');
      expect(saved.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({menuItemId: MENU.burger, quantity: 2, constraints: ['sans oignon']}),
          expect.objectContaining({menuItemId: MENU.salad, quantity: 1, constraints: []}),
        ]),
      );
    });

    it('journalise un événement order_created conforme au contrat partagé', async () => {
      const order = await createOrder(app, as.waiter, 12);

      const event = await prisma.event.findFirstOrThrow({
        where: {type: 'order_created', payload: {path: ['orderId'], equals: order.id}},
      });
      const parsed = orderCreatedEventSchema.safeParse({
        ...(event.payload as object),
        eventId: event.id,
        createdAt: event.createdAt,
      });
      expect(parsed.success).toBe(true);
    });

    it('refuse un plat inconnu (400) sans rien créer', async () => {
      const before = await prisma.order.count();

      const res = await http()
        .post('/api/orders')
        .set('Cookie', as.waiter.cookie)
        .send({tableNumber: 12, items: [{menuItemId: 'plat-fantome', quantity: 1}]})
        .expect(400);

      expect(res.body.message).toBe('Plat inconnu dans la commande');
      expect(await prisma.order.count()).toBe(before);
    });

    it.each([
      ['table hors limites', {tableNumber: 0, items: [{menuItemId: MENU.salad, quantity: 1}]}, 'tableNumber'],
      ['aucun plat', {tableNumber: 12, items: []}, 'items'],
      ['quantité trop grande', {tableNumber: 12, items: [{menuItemId: MENU.salad, quantity: 100}]}, 'items'],
    ])('valide le corps avec le schéma partagé : %s (400)', async (_name, body, field) => {
      const res = await http().post('/api/orders').set('Cookie', as.waiter.cookie).send(body).expect(400);

      expect(res.body.message).toBe('Données invalides');
      expect(res.body.errors[0].path[0]).toBe(field);
    });
  });

  describe('GET /api/orders', () => {
    it('renvoie le service en cours et le curseur du dernier événement', async () => {
      const order = await createOrder(app, as.waiter, 13);
      const lastEvent = await prisma.event.aggregate({_max: {id: true}});

      const res = await http().get('/api/orders').set('Cookie', as.cook.cookie).expect(200);

      expect(Number(res.headers['x-event-cursor'])).toBe(lastEvent._max.id);
      expect(res.body.map((o: {id: string}) => o.id)).toContain(order.id);
      expect(res.body.find((o: {id: string}) => o.id === order.id).items).toHaveLength(1);
    });
  });

  describe('PATCH /api/orders/:id/status', () => {
    it('suit le cycle complet pending → in_preparation → ready → served', async () => {
      const order = await createOrder(app, as.waiter, 14);

      await patch('cook', order.id, 'pending', 'in_preparation').expect(200);
      await patch('cook', order.id, 'in_preparation', 'ready').expect(200);
      const served = await patch('waiter', order.id, 'ready', 'served').expect(200);

      expect(served.body.status).toBe('served');
      const events = await prisma.event.findMany({
        where: {type: 'order_status_updated', payload: {path: ['orderId'], equals: order.id}},
        orderBy: {id: 'asc'},
      });
      expect(events.map((e) => (e.payload as {status: string}).status)).toEqual(['in_preparation', 'ready', 'served']);
    });

    it('renvoie 409 si la commande a été modifiée entre-temps (concurrence optimiste)', async () => {
      const order = await createOrder(app, as.waiter, 14);
      await patch('cook', order.id, 'pending', 'in_preparation').expect(200);

      const res = await patch('manager', order.id, 'pending', 'cancelled').expect(409);

      expect(res.body.message).toContain('table 14');
      expect(res.body.message).toContain('En préparation');
    });

    // Course réelle sur la base : répétée pour ne pas dépendre de la chance.
    it('n’applique qu’une seule de deux mises à jour simultanées', async () => {
      for (let i = 0; i < 5; i++) {
        const order = await createOrder(app, as.waiter, 15);

        const results = await Promise.all([
          patch('cook', order.id, 'pending', 'in_preparation'),
          patch('manager', order.id, 'pending', 'cancelled'),
        ]);

        expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
        const events = await prisma.event.count({
          where: {type: 'order_status_updated', payload: {path: ['orderId'], equals: order.id}},
        });
        expect(events).toBe(1);
      }
    });

    it('refuse une transition interdite (422)', async () => {
      const order = await createOrder(app, as.waiter, 14);

      const res = await patch('manager', order.id, 'pending', 'served').expect(422);

      expect(res.body.message).toBe('Une commande « À préparer » ne peut pas passer à « Servie ».');
    });

    it('une commande annulée ne bouge plus', async () => {
      const order = await createOrder(app, as.waiter, 14);
      await patch('manager', order.id, 'pending', 'cancelled').expect(200);

      await patch('manager', order.id, 'cancelled', 'pending').expect(422);
    });

    it('le serveur peut annuler un « servie » pendant 35 s, pas après', async () => {
      const order = await createOrder(app, as.waiter, 16);
      await patch('cook', order.id, 'pending', 'in_preparation').expect(200);
      await patch('cook', order.id, 'in_preparation', 'ready').expect(200);
      await patch('waiter', order.id, 'ready', 'served').expect(200);

      await patch('waiter', order.id, 'served', 'ready').expect(200);
      await patch('waiter', order.id, 'ready', 'served').expect(200);

      vi.useFakeTimers({toFake: ['Date']});
      vi.setSystemTime(Date.now() + 40_000);
      const late = await patch('waiter', order.id, 'served', 'ready').expect(422);
      expect(late.body.message).toContain('Trop tard pour annuler');
    });

    it('404 pour une commande inconnue', async () => {
      await patch('manager', 'commande-inconnue', 'pending', 'cancelled').expect(404);
    });

    it('400 pour un statut inconnu', async () => {
      const order = await createOrder(app, as.waiter, 14);
      await patch('manager', order.id, 'pending', 'livree').expect(400);
    });
  });

  describe('GET /api/orders/history', () => {
    const history = (from: Date, to: Date) =>
      http()
        .get('/api/orders/history')
        .set('Cookie', as.manager.cookie)
        .query({from: from.toISOString(), to: to.toISOString()});

    it('renvoie les commandes de la période, sans les précisions', async () => {
      const order = await createOrder(app, as.waiter, 17);
      const now = Date.now();

      const res = await history(new Date(now - 3600_000), new Date(now + 60_000)).expect(200);

      const found = res.body.find((o: {id: string}) => o.id === order.id);
      expect(found).toMatchObject({tableNumber: 17, status: 'pending'});
      expect(found.items[0]).toEqual({menuItemId: MENU.burger, quantity: 1, constraints: []});
    });

    it('refuse une période inversée ou de plus de 70 jours', async () => {
      const now = new Date();
      await history(now, new Date(now.getTime() - 1000)).expect(400);
      await history(new Date(now.getTime() - 71 * 24 * 3600_000), now).expect(400);
    });

    it('refuse des dates illisibles', async () => {
      await http().get('/api/orders/history').set('Cookie', as.manager.cookie).query({from: 'hier'}).expect(400);
    });
  });

  describe('GET /api/orders/updates (long polling)', () => {
    it('un curseur illisible repart du début du journal au lieu de planter', async () => {
      await createOrder(app, as.waiter, 18);

      const res = await http().get('/api/orders/updates?after=abc').set('Cookie', as.cook.cookie).expect(200);

      expect(res.body.length).toBeGreaterThan(0);
      expect(res.body[0].eventId).toBe(Math.min(...res.body.map((e: {eventId: number}) => e.eventId)));
    });
  });
});
