import {z} from 'zod';

/** État d'une table de la salle. */
export const tableStatusSchema = z.enum(['free', 'occupied', 'reserved']);

export const tableShapeSchema = z.enum(['round', 'square', 'rect']);

/** Nombre maximal de personnes qu'une action peut indiquer (la capacité réelle est vérifiée par le serveur). */
const GUESTS_MAX = 20;

/** Table telle que renvoyée par l'API et diffusée en temps réel. */
export const restaurantTableSchema = z.object({
  number: z.number().int(),
  capacity: z.number().int(),
  zone: z.string(),
  x: z.number(),
  z: z.number(),
  rotation: z.number(),
  shape: tableShapeSchema,
  status: tableStatusSchema,
  guests: z.number().int(),
  groupName: z.string().nullable(),
  occupiedSince: z.coerce.date().nullable(),
  reservationName: z.string().nullable(),
  reservationTime: z.coerce.date().nullable(),
  reservationGuests: z.number().int().nullable(),
  updatedAt: z.coerce.date(),
});

export const tableActionSchema = z.enum([
  'seated',
  'guests_changed',
  'released',
  'reserved',
  'reservation_cancelled',
]);

/** Événement `table:updated` : l'état complet de la table après l'action. */
export const tableUpdatedEventSchema = restaurantTableSchema.extend({
  action: tableActionSchema,
  eventId: z.number().int(),
  createdAt: z.coerce.date(),
});

/** Installer des clients (table libre, ou arrivée d'une réservation). */
export const seatTableSchema = z.object({
  guests: z.number().int().min(1).max(GUESTS_MAX),
  groupName: z.string().trim().max(60).optional(),
  /** Dernier état vu par le client : détecte une modification concurrente. */
  expectedStatus: z.enum(['free', 'reserved']),
});

export const updateGuestsSchema = z.object({
  guests: z.number().int().min(1).max(GUESTS_MAX),
});

export const reserveTableSchema = z.object({
  name: z.string().trim().min(1).max(60),
  time: z.coerce.date(),
  guests: z.number().int().min(1).max(GUESTS_MAX),
});

export type TableStatus = z.infer<typeof tableStatusSchema>;
export type TableShape = z.infer<typeof tableShapeSchema>;
export type RestaurantTable = z.infer<typeof restaurantTableSchema>;
export type TableAction = z.infer<typeof tableActionSchema>;
export type TableUpdatedEvent = z.infer<typeof tableUpdatedEventSchema>;
export type SeatTable = z.infer<typeof seatTableSchema>;
export type UpdateGuests = z.infer<typeof updateGuestsSchema>;
export type ReserveTable = z.infer<typeof reserveTableSchema>;
