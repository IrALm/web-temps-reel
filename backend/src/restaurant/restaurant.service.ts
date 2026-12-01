import {mkdir, unlink, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {BadRequestException, Injectable} from '@nestjs/common';
import type {RestaurantConfig, UpdateRestaurant} from '@resto/shared';
import {PrismaService} from '../prisma/prisma.service.js';

/**
 * Dossier des fichiers téléversés (logos). En Docker, c'est un volume
 * partagé avec le conteneur frontend, qui le sert sous /uploads/ ; en
 * développement, le dossier public/uploads du frontend (servi par ng serve).
 */
const UPLOADS_DIR = resolve(process.env.UPLOADS_DIR ?? join(process.cwd(), '../frontend/public/uploads'));
export const MAX_LOGO_BYTES = 2 * 1024 * 1024;

/** Formats acceptés, reconnus à leur signature binaire (pas au nom ni au type déclaré). SVG exclu : il peut contenir du script. */
const SIGNATURES: {ext: string; test: (b: Buffer) => boolean}[] = [
  {ext: 'png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))},
  {ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff},
  {
    ext: 'webp',
    test: (b) => b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP',
  },
];

export type UploadedImage = {buffer: Buffer; size: number};

@Injectable()
export class RestaurantService {
  constructor(private readonly prisma: PrismaService) {}

  async config(): Promise<RestaurantConfig> {
    const [settings, levels, stations] = await Promise.all([
      this.prisma.restaurantSettings.upsert({where: {id: 1}, update: {}, create: {id: 1}}),
      this.prisma.floorLevel.findMany({orderBy: {position: 'asc'}, include: {zones: {orderBy: {position: 'asc'}}}}),
      this.prisma.kitchenStation.findMany({orderBy: {position: 'asc'}}),
    ]);
    return {
      name: settings.name,
      logoUrl: settings.logoUrl,
      salleAnnounceDelaySec: settings.salleAnnounceDelaySec,
      levels,
      stations,
    };
  }

  async update(input: UpdateRestaurant): Promise<RestaurantConfig> {
    const previous = await this.prisma.restaurantSettings.findUnique({where: {id: 1}});
    await this.prisma.$transaction(async (tx) => {
      await tx.restaurantSettings.upsert({
        where: {id: 1},
        update: {name: input.name, logoUrl: input.logoUrl, salleAnnounceDelaySec: input.salleAnnounceDelaySec},
        create: {
          id: 1,
          name: input.name,
          logoUrl: input.logoUrl ?? null,
          salleAnnounceDelaySec: input.salleAnnounceDelaySec,
        },
      });
      for (const s of input.stations ?? []) {
        // Seuls les postes existants sont modifiables ici (le plan des postes vient de la configuration).
        await tx.kitchenStation.updateMany({
          where: {id: s.id},
          data: {name: s.name, warnMinutes: s.warnMinutes, lateMinutes: s.lateMinutes},
        });
      }
    });
    // Ancien logo téléversé remplacé : on supprime le fichier devenu inutile.
    if (input.logoUrl !== undefined && previous?.logoUrl && previous.logoUrl !== input.logoUrl) {
      await this.removeUpload(previous.logoUrl);
    }
    return this.config();
  }

  /** Enregistre le fichier dans le dossier uploads et renvoie son URL publique (pas encore appliquée). */
  async saveLogo(file: UploadedImage | undefined): Promise<{logoUrl: string}> {
    if (!file?.buffer?.length) throw new BadRequestException('Aucun fichier reçu.');
    if (file.size > MAX_LOGO_BYTES) throw new BadRequestException('Logo trop lourd : 2 Mo maximum.');
    const kind = SIGNATURES.find((s) => s.test(file.buffer));
    if (!kind) throw new BadRequestException('Format non pris en charge : utilisez PNG, JPEG ou WebP.');
    await mkdir(UPLOADS_DIR, {recursive: true});
    const name = `logo-${Date.now()}.${kind.ext}`;
    await writeFile(join(UPLOADS_DIR, name), file.buffer);
    return {logoUrl: `/uploads/${name}`};
  }

  private async removeUpload(url: string): Promise<void> {
    const match = /^\/uploads\/([a-z0-9._-]+)$/i.exec(url);
    if (!match) return;
    await unlink(join(UPLOADS_DIR, match[1])).catch(() => {});
  }
}
