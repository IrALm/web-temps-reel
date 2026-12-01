import {existsSync} from 'node:fs';
import {join} from 'node:path';
import type {NestExpressApplication} from '@nestjs/platform-express';
import request from 'supertest';
import {PrismaService} from '../src/prisma/prisma.service.js';
import {type Role, type TestSession, createOrder, createTestApp, sessions} from './helpers/app.js';

/** Signature binaire minimale d'un PNG (le serveur reconnaît le format à ses premiers octets). */
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);

describe('Réglages du restaurant et chat', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let as: Record<Role, TestSession>;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    as = await sessions(app);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('restaurant', () => {
    it('renvoie la configuration : nom, niveaux et postes de cuisine', async () => {
      const res = await http().get('/api/restaurant').expect(200);

      expect(res.body.name).toBe('Brasserie du Marché');
      expect(res.body.levels.length).toBeGreaterThan(0);
      expect(res.body.stations.map((s: {id: string}) => s.id)).toEqual(['chaud', 'froid', 'patisserie', 'bar']);
    });

    it('le responsable renomme le restaurant et ajuste les seuils d’un poste', async () => {
      const before = (await http().get('/api/restaurant')).body;
      try {
        const res = await http()
          .patch('/api/restaurant')
          .set('Cookie', as.manager.cookie)
          .send({
            name: 'Chez Alice',
            salleAnnounceDelaySec: before.salleAnnounceDelaySec,
            stations: [{id: 'bar', name: 'Bar', warnMinutes: 2, lateMinutes: 4}],
          })
          .expect(200);

        expect(res.body.name).toBe('Chez Alice');
        expect(res.body.stations.find((s: {id: string}) => s.id === 'bar')).toMatchObject({
          warnMinutes: 2,
          lateMinutes: 4,
        });
      } finally {
        await http()
          .patch('/api/restaurant')
          .set('Cookie', as.manager.cookie)
          .send({
            name: before.name,
            salleAnnounceDelaySec: before.salleAnnounceDelaySec,
            stations: [{id: 'bar', name: 'Bar', warnMinutes: 3, lateMinutes: 6}],
          })
          .expect(200);
      }
    });

    describe('téléversement du logo', () => {
      const upload = (content: Buffer, filename: string) =>
        http().post('/api/restaurant/logo').set('Cookie', as.manager.cookie).attach('logo', content, filename);

      it('accepte un PNG et l’enregistre dans le dossier des uploads', async () => {
        const res = await upload(PNG, 'logo.png').expect(201);

        expect(res.body.logoUrl).toMatch(/^\/uploads\/logo-\d+\.png$/);
        const file = join(process.env.UPLOADS_DIR!, res.body.logoUrl.replace('/uploads/', ''));
        expect(existsSync(file)).toBe(true);
      });

      it('reconnaît le format au contenu, pas au nom du fichier', async () => {
        const res = await upload(Buffer.from('<svg onload="alert(1)"></svg>'), 'logo.png').expect(400);
        expect(res.body.message).toBe('Format non pris en charge : utilisez PNG, JPEG ou WebP.');
      });

      it('refuse un fichier de plus de 2 Mo (413)', async () => {
        const big = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
        await upload(big, 'logo.png').expect(413);
      });

      it('refuse une requête sans fichier (400)', async () => {
        await http().post('/api/restaurant/logo').set('Cookie', as.manager.cookie).expect(400);
      });

      it('supprime l’ancien logo téléversé quand il est remplacé', async () => {
        const original = (await http().get('/api/restaurant')).body.logoUrl;
        const fileOf = (url: string) => join(process.env.UPLOADS_DIR!, url.replace('/uploads/', ''));
        const apply = (logoUrl: string | null) =>
          http().patch('/api/restaurant').set('Cookie', as.manager.cookie).send({logoUrl}).expect(200);

        const first = (await upload(PNG, 'a.png').expect(201)).body.logoUrl;
        await apply(first);
        // Date.now() sert de nom de fichier : on garantit deux noms différents.
        await new Promise((r) => setTimeout(r, 5));
        const second = (await upload(PNG, 'b.png').expect(201)).body.logoUrl;
        await apply(second);

        expect(existsSync(fileOf(first))).toBe(false);
        expect(existsSync(fileOf(second))).toBe(true);

        await apply(original);
        expect(existsSync(fileOf(second))).toBe(false);
      });
    });
  });

  describe('chat (REST)', () => {
    it('donne l’historique du canal général et d’un canal de commande existante', async () => {
      const order = await createOrder(app, as.waiter, 22);

      await http().get('/api/chat/restaurant-general/messages').set('Cookie', as.cook.cookie).expect(200);
      await http().get(`/api/chat/order-${order.id}/messages`).set('Cookie', as.cook.cookie).expect(200);
    });

    it('refuse un canal arbitraire ou celui d’une commande inexistante (404)', async () => {
      await http().get('/api/chat/salon-secret/messages').set('Cookie', as.cook.cookie).expect(404);
      await http().get('/api/chat/order-inconnue/messages').set('Cookie', as.cook.cookie).expect(404);
      await http().post('/api/chat/salon-secret/read').set('Cookie', as.cook.cookie).expect(404);
    });

    it('compte les non-lus par utilisateur et les remet à zéro à la lecture', async () => {
      await prisma.chatMessage.create({
        data: {channelId: 'restaurant-general', authorId: 'seed-waiter', content: 'Table 7 prête ?'},
      });
      const unread = async () => {
        const res = await http().get('/api/chat/summary').set('Cookie', as.cook.cookie).expect(200);
        return res.body.find((s: {channelId: string}) => s.channelId === 'restaurant-general');
      };

      expect((await unread()).unread).toBeGreaterThan(0);
      expect((await unread()).lastMessage.content).toBe('Table 7 prête ?');

      await http().post('/api/chat/restaurant-general/read').set('Cookie', as.cook.cookie).expect(204);
      expect((await unread()).unread).toBe(0);
    });
  });
});
