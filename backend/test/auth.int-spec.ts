import {createHash} from 'node:crypto';
import type {NestExpressApplication} from '@nestjs/platform-express';
import request from 'supertest';
import {ACCESS_COOKIE, REFRESH_COOKIE} from '../src/auth/session.service.js';
import {PrismaService} from '../src/prisma/prisma.service.js';
import {PASSWORD, cookieValue, createTestApp, sessionFor, setCookie} from './helpers/app.js';

/**
 * Sessions à deux cookies httpOnly : token d'accès (JWT, 15 min) et refresh
 * token (opaque, 7 jours, à usage unique). Ce fichier fait 4 connexions par
 * POST /login (limite : 5 par minute) ; les autres sessions passent par
 * SessionService.
 */
/** Les refresh tokens sont stockés hachés (SHA-256), comme dans SessionService. */
const sha256 = (raw: string) => createHash('sha256').update(raw).digest('hex');

describe('Authentification et sessions', () => {
  let app: NestExpressApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('POST /api/auth/login', () => {
    it('ouvre une session et pose deux cookies httpOnly, SameSite=Strict', async () => {
      const res = await http().post('/api/auth/login').send({name: 'Bob Waiter', password: PASSWORD}).expect(200);

      expect(res.body).toEqual({id: 'seed-waiter', name: 'Bob Waiter', role: 'waiter'});
      const access = setCookie(res, ACCESS_COOKIE)!;
      const refresh = setCookie(res, REFRESH_COOKIE)!;
      expect(access).toMatch(/HttpOnly/);
      expect(access).toMatch(/SameSite=Strict/);
      expect(access).toMatch(/Path=\/;/);
      expect(access).toMatch(/Max-Age=900/);
      // Le refresh token n'est envoyé qu'aux routes d'authentification.
      expect(refresh).toMatch(/Path=\/api\/auth;/);
      expect(refresh).toMatch(/HttpOnly/);
      // En HTTP simple, pas de drapeau Secure.
      expect(access).not.toMatch(/Secure/);
    });

    it('pose des cookies Secure derrière le proxy HTTPS (X-Forwarded-Proto, trust proxy)', async () => {
      const res = await http()
        .post('/api/auth/login')
        .set('X-Forwarded-Proto', 'https')
        .send({name: 'Alice Manager', password: PASSWORD})
        .expect(200);

      expect(setCookie(res, ACCESS_COOKIE)).toMatch(/Secure/);
      expect(setCookie(res, REFRESH_COOKIE)).toMatch(/Secure/);
    });

    it('répond pareil à un mauvais mot de passe et à un compte inconnu (pas d’énumération)', async () => {
      const wrong = await http().post('/api/auth/login').send({name: 'Bob Waiter', password: 'mauvais'}).expect(401);
      const unknown = await http().post('/api/auth/login').send({name: 'Personne', password: PASSWORD}).expect(401);

      expect(wrong.body.message).toBe('Identifiants invalides');
      expect(unknown.body.message).toBe(wrong.body.message);
      expect(wrong.headers['set-cookie']).toBeUndefined();
    });

    it('valide le corps de la requête (400) sans compter comme tentative de connexion réussie', async () => {
      const res = await http().post('/api/auth/login').send({name: ''}).expect(400);

      expect(res.body.message).toBe('Données invalides');
      expect(res.body.errors.map((e: {path: string[]}) => e.path[0])).toEqual(
        expect.arrayContaining(['name', 'password']),
      );
    });
  });

  describe('GET /api/auth/me', () => {
    it('reconnaît la session et ne renvoie jamais le mot de passe', async () => {
      const {cookie} = await sessionFor(app, 'cook');

      const res = await http().get('/api/auth/me').set('Cookie', cookie).expect(200);

      expect(res.body).toEqual({id: 'seed-cook', name: 'Chloe Cook', role: 'cook'});
    });

    it('refuse un token d’accès falsifié', async () => {
      const {accessToken} = await sessionFor(app, 'cook');
      const [header, payload] = accessToken.split('.');
      const forged = `${header}.${payload}.signature-inventee`;

      await http().get('/api/auth/me').set('Cookie', `${ACCESS_COOKIE}=${forged}`).expect(401);
    });

    it('relit le rôle en base à chaque requête (un changement de rôle s’applique tout de suite)', async () => {
      const prisma = app.get(PrismaService);
      const {cookie} = await sessionFor(app, 'cook');
      try {
        await prisma.user.update({where: {id: 'seed-cook'}, data: {role: 'waiter'}});
        const res = await http().get('/api/auth/me').set('Cookie', cookie).expect(200);
        expect(res.body.role).toBe('waiter');
      } finally {
        await prisma.user.update({where: {id: 'seed-cook'}, data: {role: 'cook'}});
      }
    });
  });

  describe('POST /api/auth/refresh', () => {
    it('fait tourner le refresh token et émet un nouveau token d’accès', async () => {
      const session = await sessionFor(app, 'waiter');

      const res = await http()
        .post('/api/auth/refresh')
        .set('Cookie', `${REFRESH_COOKIE}=${session.refreshToken}`)
        .expect(200);

      const newRefresh = cookieValue(res, REFRESH_COOKIE)!;
      const newAccess = cookieValue(res, ACCESS_COOKIE)!;
      expect(res.body).toMatchObject({id: 'seed-waiter', role: 'waiter'});
      expect(newRefresh).toBeTruthy();
      expect(newRefresh).not.toBe(session.refreshToken);
      await http().get('/api/auth/me').set('Cookie', `${ACCESS_COOKIE}=${newAccess}`).expect(200);
    });

    it('tolère un second rafraîchissement simultané (autre onglet) sans nouveau refresh token', async () => {
      const session = await sessionFor(app, 'waiter');
      const cookie = `${REFRESH_COOKIE}=${session.refreshToken}`;

      await http().post('/api/auth/refresh').set('Cookie', cookie).expect(200);
      const second = await http().post('/api/auth/refresh').set('Cookie', cookie).expect(200);

      expect(cookieValue(second, ACCESS_COOKIE)).toBeTruthy();
      expect(setCookie(second, REFRESH_COOKIE)).toBeUndefined();
    });

    it('révoque toute la session si un ancien refresh token est rejoué après 10 s (vol)', async () => {
      const session = await sessionFor(app, 'waiter');
      const old = `${REFRESH_COOKIE}=${session.refreshToken}`;
      const rotated = await http().post('/api/auth/refresh').set('Cookie', old).expect(200);
      const newRefresh = cookieValue(rotated, REFRESH_COOKIE)!;

      vi.useFakeTimers({toFake: ['Date']});
      vi.setSystemTime(Date.now() + 11_000);
      const replay = await http().post('/api/auth/refresh').set('Cookie', old).expect(401);
      vi.useRealTimers();

      // Les cookies sont effacés côté navigateur…
      expect(setCookie(replay, ACCESS_COOKIE)).toMatch(/Max-Age=0/);
      // … et la session est morte : ni l'accès d'origine ni le nouveau refresh token ne marchent.
      await http().get('/api/auth/me').set('Cookie', session.cookie).expect(401);
      await http().post('/api/auth/refresh').set('Cookie', `${REFRESH_COOKIE}=${newRefresh}`).expect(401);
    });

    it('refuse un refresh token absent ou inconnu', async () => {
      await http().post('/api/auth/refresh').expect(401);
      await http().post('/api/auth/refresh').set('Cookie', `${REFRESH_COOKIE}=nimporte-quoi`).expect(401);
    });

    it('refuse un refresh token expiré (7 jours) et efface les cookies', async () => {
      const session = await sessionFor(app, 'waiter');
      await app.get(PrismaService).refreshToken.update({
        where: {tokenHash: sha256(session.refreshToken)},
        data: {expiresAt: new Date(Date.now() - 1000)},
      });

      const res = await http()
        .post('/api/auth/refresh')
        .set('Cookie', `${REFRESH_COOKIE}=${session.refreshToken}`)
        .expect(401);

      expect(setCookie(res, REFRESH_COOKIE)).toMatch(/Max-Age=0/);
    });

    it('refuse le refresh d’une session révoquée', async () => {
      const session = await sessionFor(app, 'waiter');
      const prisma = app.get(PrismaService);
      const {sessionId} = await prisma.refreshToken.findUniqueOrThrow({
        where: {tokenHash: sha256(session.refreshToken)},
      });
      // Révocation sans suppression des tokens (cas d'une révocation faite ailleurs).
      await prisma.session.update({where: {id: sessionId}, data: {revokedAt: new Date()}});

      await http().post('/api/auth/refresh').set('Cookie', `${REFRESH_COOKIE}=${session.refreshToken}`).expect(401);
      await http().get('/api/auth/me').set('Cookie', session.cookie).expect(401);
    });
  });

  describe('POST /api/auth/logout', () => {
    it('révoque la session côté serveur : le token d’accès encore valide est refusé', async () => {
      const session = await sessionFor(app, 'manager');
      await http().get('/api/auth/me').set('Cookie', session.cookie).expect(200);

      const res = await http().post('/api/auth/logout').set('Cookie', session.cookie).expect(204);

      expect(setCookie(res, ACCESS_COOKIE)).toMatch(/Max-Age=0/);
      expect(setCookie(res, REFRESH_COOKIE)).toMatch(/Max-Age=0/);
      await http().get('/api/auth/me').set('Cookie', session.cookie).expect(401);
      await http().post('/api/auth/refresh').set('Cookie', session.cookie).expect(401);
    });

    it('révoque aussi avec le seul token d’accès', async () => {
      const session = await sessionFor(app, 'manager');

      await http().post('/api/auth/logout').set('Cookie', `${ACCESS_COOKIE}=${session.accessToken}`).expect(204);

      await http().get('/api/auth/me').set('Cookie', session.cookie).expect(401);
    });

    it('accepte une déconnexion sans session (route publique)', async () => {
      await http().post('/api/auth/logout').expect(204);
    });
  });
});
