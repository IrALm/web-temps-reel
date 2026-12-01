import type {NestExpressApplication} from '@nestjs/platform-express';
import {tableUpdatedEventSchema} from '@resto/shared';
import request from 'supertest';
import {PrismaService} from '../src/prisma/prisma.service.js';
import {type Role, type TestSession, createOrder, createTestApp, resetTable, sessions} from './helpers/app.js';

/** Table 1 du seed : salle, 4 places. Remise à « libre » avant chaque test. */
const T = 1;

describe('Tables (jumeau numérique de la salle)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let as: Record<Role, TestSession>;
  const post = (path: string, body: object = {}, role: Role = 'waiter') =>
    request(app.getHttpServer()).post(`/api/tables/${path}`).set('Cookie', as[role].cookie).send(body);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    as = await sessions(app);
  });

  beforeEach(async () => {
    await resetTable(app, T);
  });

  afterAll(async () => {
    await resetTable(app, T);
    await app.close();
  });

  it('liste les 34 tables du plan, triées par numéro', async () => {
    const res = await request(app.getHttpServer()).get('/api/tables').set('Cookie', as.cook.cookie).expect(200);

    expect(res.body).toHaveLength(34);
    const numbers: number[] = res.body.map((t: {number: number}) => t.number);
    expect(numbers).toEqual(numbers.toSorted((a, b) => a - b));
  });

  describe('installer des clients', () => {
    it('occupe la table et publie table_updated (contrat partagé)', async () => {
      const res = await post(`${T}/seat`, {guests: 3, groupName: 'Anniversaire', expectedStatus: 'free'}).expect(200);

      expect(res.body).toMatchObject({number: T, status: 'occupied', guests: 3, groupName: 'Anniversaire'});
      expect(res.body.occupiedSince).toBeTruthy();
      const event = await prisma.event.findFirstOrThrow({where: {type: 'table_updated'}, orderBy: {id: 'desc'}});
      const parsed = tableUpdatedEventSchema.safeParse({
        ...(event.payload as object),
        eventId: event.id,
        createdAt: event.createdAt,
      });
      expect(parsed.success).toBe(true);
      expect(parsed.data).toMatchObject({number: T, action: 'seated'});
    });

    it('refuse plus de personnes que la capacité (422)', async () => {
      const res = await post(`${T}/seat`, {guests: 5, expectedStatus: 'free'}).expect(422);
      expect(res.body.message).toBe('La table 1 accueille 4 personnes au maximum.');
    });

    it('renvoie 409 si la table n’est plus dans l’état vu par le client', async () => {
      await post(`${T}/seat`, {guests: 2, expectedStatus: 'free'}).expect(200);

      const res = await post(`${T}/seat`, {guests: 2, expectedStatus: 'free'}).expect(409);
      expect(res.body.message).toContain('Occupée');
    });

    it('un seul serveur l’emporte quand deux installent en même temps', async () => {
      for (let i = 0; i < 5; i++) {
        await resetTable(app, T);
        const results = await Promise.all([
          post(`${T}/seat`, {guests: 2, expectedStatus: 'free'}),
          post(`${T}/seat`, {guests: 4, expectedStatus: 'free'}, 'manager'),
        ]);
        expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      }
    });
  });

  it('ajuste le nombre de personnes dans la limite de la capacité', async () => {
    await post(`${T}/seat`, {guests: 2, expectedStatus: 'free'}).expect(200);
    const patch = (guests: number) =>
      request(app.getHttpServer()).patch(`/api/tables/${T}/guests`).set('Cookie', as.waiter.cookie).send({guests});

    expect((await patch(4).expect(200)).body.guests).toBe(4);
    await patch(5).expect(422);
  });

  describe('libérer', () => {
    it('refuse tant qu’une commande de la table est en cours', async () => {
      await post(`${T}/seat`, {guests: 2, expectedStatus: 'free'}).expect(200);
      await createOrder(app, as.waiter, T);

      const res = await post(`${T}/release`).expect(409);
      expect(res.body.message).toBe('Impossible de libérer la table 1 : 1 commande est encore en cours.');
    });

    it('accorde le message au pluriel', async () => {
      await post(`${T}/seat`, {guests: 2, expectedStatus: 'free'}).expect(200);
      await createOrder(app, as.waiter, T);
      await createOrder(app, as.waiter, T);

      const res = await post(`${T}/release`).expect(409);
      expect(res.body.message).toBe('Impossible de libérer la table 1 : 2 commandes sont encore en cours.');
    });

    it('libère une fois les commandes servies ou annulées', async () => {
      await post(`${T}/seat`, {guests: 2, expectedStatus: 'free'}).expect(200);
      const order = await createOrder(app, as.waiter, T);
      await request(app.getHttpServer())
        .patch(`/api/orders/${order.id}/status`)
        .set('Cookie', as.manager.cookie)
        .send({expectedStatus: 'pending', requestedStatus: 'cancelled'})
        .expect(200);

      const res = await post(`${T}/release`).expect(200);
      expect(res.body).toMatchObject({status: 'free', guests: 0, groupName: null, occupiedSince: null});
    });

    it('refuse de libérer une table libre (409)', async () => {
      await post(`${T}/release`).expect(409);
    });
  });

  describe('réservations', () => {
    const in2h = () => new Date(Date.now() + 2 * 3600_000).toISOString();

    it('réserve, puis accueille les clients sous le nom de la réservation', async () => {
      const reserved = await post(`${T}/reserve`, {name: 'M. Martin', time: in2h(), guests: 3}).expect(200);
      expect(reserved.body).toMatchObject({status: 'reserved', reservationName: 'M. Martin', reservationGuests: 3});

      const seated = await post(`${T}/seat`, {guests: 3, expectedStatus: 'reserved'}).expect(200);
      expect(seated.body).toMatchObject({status: 'occupied', groupName: 'M. Martin', reservationName: null});
    });

    it('annule une réservation', async () => {
      await post(`${T}/reserve`, {name: 'M. Martin', time: in2h(), guests: 2}).expect(200);

      const res = await post(`${T}/cancel-reservation`).expect(200);
      expect(res.body).toMatchObject({status: 'free', reservationName: null, reservationTime: null});
    });

    it('valide la réservation (nom vide → 400)', async () => {
      await post(`${T}/reserve`, {name: '  ', time: in2h(), guests: 2}).expect(400);
    });
  });

  it('404 pour une table inexistante, 400 pour un numéro illisible', async () => {
    await post('999/seat', {guests: 2, expectedStatus: 'free'}).expect(404);
    await post('abc/seat', {guests: 2, expectedStatus: 'free'}).expect(400);
  });
});
