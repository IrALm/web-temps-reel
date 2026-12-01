import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import type { AuthenticatedUser } from '../../src/auth/auth.service.js';
import { ACCESS_COOKIE, REFRESH_COOKIE, SessionService } from '../../src/auth/session.service.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';

/** Monte l'application complète, configurée comme en production (préfixe /api, trust proxy). */
export async function createTestApp(): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  configureApp(app);
  await app.init();
  return app;
}

/**
 * Démarre l'écoute sur un port libre (nécessaire pour Socket.IO, le WebSocket
 * natif et le SSE) et renvoie l'URL de base, ex. `http://127.0.0.1:53124`.
 */
export async function listen(app: INestApplication): Promise<string> {
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

/** Comptes créés par prisma/seed.js (mot de passe commun : password123). */
export const SEED_USERS = {
  manager: 'Alice Manager',
  waiter: 'Bob Waiter',
  cook: 'Chloe Cook',
} as const;
export type Role = keyof typeof SEED_USERS;
export const PASSWORD = 'password123';

/** Plats du seed utilisés dans les tests. */
export const MENU = { salad: 'seed-salad', burger: 'seed-burger' } as const;

/**
 * Se connecte par `POST /api/auth/login` et renvoie un agent supertest qui
 * garde les cookies. Attention : 5 connexions par minute et par IP au plus ;
 * préférer `sessionFor` quand la connexion elle-même n'est pas testée.
 */
export async function loginAs(app: INestApplication, role: Role) {
  const agent = request.agent(app.getHttpServer());
  await agent.post('/api/auth/login').send({ name: SEED_USERS[role], password: PASSWORD }).expect(200);
  return agent;
}

export type TestSession = {
  user: AuthenticatedUser;
  /** En-tête `Cookie` prêt à l'emploi (accès + refresh). */
  cookie: string;
  accessToken: string;
  refreshToken: string;
};

/**
 * Ouvre une session directement via SessionService (même mécanisme que le
 * login, sans passer par la limite de 5 tentatives par minute).
 */
export async function sessionFor(app: INestApplication, role: Role): Promise<TestSession> {
  const user = await app.get(PrismaService).user.findFirstOrThrow({
    where: { name: SEED_USERS[role] },
    select: { id: true, name: true, role: true },
  });
  const tokens = await app.get(SessionService).open(user);
  return {
    user,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken!,
    cookie: `${ACCESS_COOKIE}=${tokens.accessToken}; ${REFRESH_COOKIE}=${tokens.refreshToken}`,
  };
}

/** Sessions des trois rôles, ouvertes une fois par fichier de test. */
export async function sessions(app: INestApplication): Promise<Record<Role, TestSession>> {
  return {
    manager: await sessionFor(app, 'manager'),
    waiter: await sessionFor(app, 'waiter'),
    cook: await sessionFor(app, 'cook'),
  };
}

/** Valeur d'un cookie dans les en-têtes `Set-Cookie` d'une réponse (`undefined` s'il est absent). */
export function setCookie(res: request.Response, name: string): string | undefined {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  return raw?.find((c) => c.startsWith(`${name}=`));
}

export function cookieValue(res: request.Response, name: string): string | undefined {
  return setCookie(res, name)?.split(';')[0].slice(name.length + 1);
}

/** Remet une table dans l'état « libre », sans commande en cours (isolation entre tests). */
export async function resetTable(app: INestApplication, number: number): Promise<void> {
  const prisma = app.get(PrismaService);
  await prisma.order.updateMany({
    where: { tableNumber: number, status: { in: ['pending', 'in_preparation', 'ready'] } },
    data: { status: 'cancelled' },
  });
  await prisma.restaurantTable.update({
    where: { number },
    data: {
      status: 'free',
      guests: 0,
      groupName: null,
      occupiedSince: null,
      reservationName: null,
      reservationTime: null,
      reservationGuests: null,
    },
  });
}

/** Crée une commande par l'API, au nom du serveur de la session donnée. */
export async function createOrder(app: INestApplication, waiter: TestSession, tableNumber: number) {
  const res = await request(app.getHttpServer())
    .post('/api/orders')
    .set('Cookie', waiter.cookie)
    .send({ tableNumber, items: [{ menuItemId: MENU.burger, quantity: 1 }] })
    .expect(201);
  return res.body as { id: string; status: string; tableNumber: number; waiterId: string };
}
