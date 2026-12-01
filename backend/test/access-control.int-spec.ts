import type {NestExpressApplication} from '@nestjs/platform-express';
import request from 'supertest';
import {type Role, type TestSession, MENU, createOrder, createTestApp, resetTable, sessions} from './helpers/app.js';

type Method = 'get' | 'post' | 'patch';

/** Toutes les routes REST qui exigent une session. */
const PROTECTED: [Method, string][] = [
  ['get', '/api/auth/me'],
  ['get', '/api/users'],
  ['get', '/api/menu-items'],
  ['get', '/api/orders'],
  ['get', '/api/orders/history'],
  ['get', '/api/orders/updates'],
  ['get', '/api/orders/stream'],
  ['post', '/api/orders'],
  ['patch', '/api/orders/x/status'],
  ['get', '/api/tables'],
  ['post', '/api/tables/1/seat'],
  ['patch', '/api/tables/1/guests'],
  ['post', '/api/tables/1/release'],
  ['post', '/api/tables/1/reserve'],
  ['post', '/api/tables/1/cancel-reservation'],
  ['patch', '/api/restaurant'],
  ['post', '/api/restaurant/logo'],
  ['get', '/api/chat/summary'],
  ['get', '/api/chat/restaurant-general/messages'],
  ['post', '/api/chat/restaurant-general/read'],
];

describe('Contrôle d’accès', () => {
  let app: NestExpressApplication;
  let as: Record<Role, TestSession>;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
    as = await sessions(app);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('sans session', () => {
    it.each(PROTECTED)('%s %s → 401', async (method, url) => {
      await http()[method](url).expect(401);
    });

    it('la configuration du restaurant reste publique (page de connexion)', async () => {
      const res = await http().get('/api/restaurant').expect(200);
      expect(res.body.name).toBeTruthy();
    });

    it('n’expose pas Express (en-tête X-Powered-By retiré)', async () => {
      const res = await http().get('/api/restaurant');
      expect(res.headers['x-powered-by']).toBeUndefined();
    });

    it('les routes hors /api ne sont pas servies par l’API', async () => {
      await http().get('/orders').expect(404);
    });
  });

  describe('par rôle', () => {
    it.each<[Role, number]>([
      ['waiter', 201],
      ['manager', 201],
      ['cook', 403],
    ])('création de commande : %s → %i', async (role, status) => {
      await http()
        .post('/api/orders')
        .set('Cookie', as[role].cookie)
        .send({tableNumber: 25, items: [{menuItemId: MENU.salad, quantity: 1}]})
        .expect(status);
    });

    it.each<[Role, number]>([
      ['manager', 200],
      ['waiter', 403],
      ['cook', 403],
    ])('historique des ventes : %s → %i', async (role, status) => {
      const to = new Date();
      const from = new Date(to.getTime() - 24 * 3600_000);
      await http()
        .get('/api/orders/history')
        .query({from: from.toISOString(), to: to.toISOString()})
        .set('Cookie', as[role].cookie)
        .expect(status);
    });

    it.each<[Role, number]>([
      ['manager', 200],
      ['waiter', 403],
      ['cook', 403],
    ])('réglages du restaurant : %s → %i', async (role, status) => {
      const current = await http().get('/api/restaurant');
      await http()
        .patch('/api/restaurant')
        .set('Cookie', as[role].cookie)
        .send({name: current.body.name, salleAnnounceDelaySec: current.body.salleAnnounceDelaySec})
        .expect(status);
    });

    it.each<[Role, number]>([
      ['waiter', 200],
      ['manager', 200],
      ['cook', 403],
    ])('installer des clients : %s → %i', async (role, status) => {
      await resetTable(app, 26);
      await http()
        .post('/api/tables/26/seat')
        .set('Cookie', as[role].cookie)
        .send({guests: 2, expectedStatus: 'free'})
        .expect(status);
    });

    it('la cuisine consulte les tables sans pouvoir les modifier', async () => {
      await http().get('/api/tables').set('Cookie', as.cook.cookie).expect(200);
    });

    it("l'annuaire de l'équipe donne noms et rôles, jamais les mots de passe", async () => {
      const res = await http().get('/api/users').set('Cookie', as.cook.cookie).expect(200);

      expect(res.body.map((u: {name: string}) => u.name)).toEqual([
        'Alice Manager',
        'Bob Waiter',
        'Chloe Cook',
        'Inès Waiter',
      ]);
      for (const user of res.body) {
        expect(Object.keys(user).sort()).toEqual(['id', 'name', 'role']);
      }
    });

    it('la carte est lisible par tous les rôles connectés', async () => {
      const res = await http().get('/api/menu-items').set('Cookie', as.waiter.cookie).expect(200);

      expect(res.body).toHaveLength(18);
      expect(res.body[0]).toEqual(
        expect.objectContaining({id: expect.any(String), name: expect.any(String), price: expect.any(Number)}),
      );
    });

    describe('transitions de commande', () => {
      const patch = (role: Role, id: string, expectedStatus: string, requestedStatus: string) =>
        http().patch(`/api/orders/${id}/status`).set('Cookie', as[role].cookie).send({expectedStatus, requestedStatus});

      it('la cuisine prépare, le serveur ne peut pas', async () => {
        const order = await createOrder(app, as.waiter, 27);

        await patch('waiter', order.id, 'pending', 'in_preparation').expect(403);
        await patch('cook', order.id, 'pending', 'in_preparation').expect(200);
      });

      it('le serveur sert, la cuisine ne peut pas', async () => {
        const order = await createOrder(app, as.waiter, 27);
        await patch('cook', order.id, 'pending', 'in_preparation').expect(200);
        await patch('cook', order.id, 'in_preparation', 'ready').expect(200);

        await patch('cook', order.id, 'ready', 'served').expect(403);
        await patch('waiter', order.id, 'ready', 'served').expect(200);
      });

      it('seul le responsable annule', async () => {
        const order = await createOrder(app, as.waiter, 27);

        await patch('waiter', order.id, 'pending', 'cancelled').expect(403);
        await patch('cook', order.id, 'pending', 'cancelled').expect(403);
        await patch('manager', order.id, 'pending', 'cancelled').expect(200);
      });
    });
  });
});
