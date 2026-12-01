import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PASSWORD, createTestApp } from './helpers/app.js';

/** Fichier séparé : une application neuve, donc un compteur de tentatives à zéro. */
describe('Limite de tentatives de connexion', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('bloque la 6e tentative de la minute (429), même avec le bon mot de passe', async () => {
    const login = (password: string) =>
      request(app.getHttpServer()).post('/api/auth/login').send({ name: 'Bob Waiter', password });

    for (let i = 0; i < 5; i++) {
      await login('mauvais').expect(401);
    }
    await login(PASSWORD).expect(429);
  });

  it('compte par adresse IP réelle (X-Forwarded-For du proxy) : un autre client n’est pas bloqué', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', '203.0.113.7')
      .send({ name: 'Bob Waiter', password: PASSWORD })
      .expect(200);
  });
});
