import {z} from 'zod';

/** Style de décor 3D d'un niveau (rez-de-chaussée avec cuisine, salle intérieure, toit-terrasse). */
export const levelStyleSchema = z.enum(['ground', 'indoor', 'rooftop']);

export const floorZoneSchema = z.object({
  key: z.string(),
  label: z.string(),
  levelId: z.string(),
  position: z.number().int(),
});

export const floorLevelSchema = z.object({
  id: z.string(),
  name: z.string(),
  position: z.number().int(),
  style: levelStyleSchema,
  zones: z.array(floorZoneSchema),
});

export const kitchenStationSchema = z.object({
  id: z.string(),
  name: z.string(),
  position: z.number().int(),
  /** Minutes avant l'alerte « attention » (fond ambré) sur l'écran cuisine. */
  warnMinutes: z.number().int(),
  /** Minutes avant l'alerte « retard » (bloc rouge). */
  lateMinutes: z.number().int(),
});

/** Configuration du restaurant : identité, plan (niveaux, zones), postes de cuisine. */
export const restaurantConfigSchema = z.object({
  name: z.string(),
  logoUrl: z.string().nullable(),
  /** Délai avant l'annonce « commande prête » en salle si personne ne l'a servie (0 = tout de suite). */
  salleAnnounceDelaySec: z.number().int(),
  levels: z.array(floorLevelSchema),
  stations: z.array(kitchenStationSchema),
});

/** Logo : une des propositions fournies (/logos/…) ou un fichier téléversé (/uploads/…). */
const logoUrlSchema = z
  .string()
  .regex(/^\/(logos|uploads)\/[a-z0-9._-]+\.(png|jpe?g|webp)$/i, 'Logo invalide');

export const updateRestaurantSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  logoUrl: logoUrlSchema.nullable().optional(),
  salleAnnounceDelaySec: z.number().int().min(0).max(600).optional(),
  stations: z
    .array(
      z
        .object({
          id: z.string().min(1).max(40),
          name: z.string().trim().min(1).max(30),
          warnMinutes: z.number().int().min(1).max(120),
          lateMinutes: z.number().int().min(2).max(180),
        })
        .refine((s) => s.lateMinutes > s.warnMinutes, {
          message: 'Le seuil de retard doit dépasser le seuil d’attention',
        }),
    )
    .max(12)
    .optional(),
});

export type LevelStyle = z.infer<typeof levelStyleSchema>;
export type FloorZone = z.infer<typeof floorZoneSchema>;
export type FloorLevel = z.infer<typeof floorLevelSchema>;
export type KitchenStation = z.infer<typeof kitchenStationSchema>;
export type RestaurantConfig = z.infer<typeof restaurantConfigSchema>;
export type UpdateRestaurant = z.infer<typeof updateRestaurantSchema>;
