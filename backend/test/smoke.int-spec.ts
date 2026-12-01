import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createTestApp, loginAs } from './helpers/app.js';

/** Vérifie le socle : app montée, base migrée et seedée, sessions par cookie. */
describe('Socle des tests d’intégration', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('refuse /api/auth/me sans session (401)', async () => {
    await request(app.getHttpServer()).get('/api/auth/me').expect(401);
  });

  it('ouvre une session avec un compte du seed et la reconnaît ensuite', async () => {
    const agent = await loginAs(app, 'waiter');

    const me = await agent.get('/api/auth/me').expect(200);

    expect(me.body).toMatchObject({ name: 'Bob Waiter', role: 'waiter' });
    expect(me.body).not.toHaveProperty('password');
  });
});
