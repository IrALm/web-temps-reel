import {z} from 'zod';

/**
 * Cycle de vie : pending → in_preparation → ready (prête au passe) → served.
 * Annulation possible avant le service. Le serveur peut revenir de `served`
 * à `ready` pendant quelques secondes (« servie » tapé par erreur).
 */
export const orderStatusSchema = z.enum([
  'pending',
  'in_preparation',
  'ready',
  'served',
  'cancelled',
]);

export const menuItemSchema = z.object({
  name: z.string().min(1),
  price: z.number().nonnegative(),
  category: z.string().min(1),
  /** URL relative (fichier local servi par le frontend) ou absolue (API externe). */
  imageUrl: z.string().min(1).optional(),
  /** Poste de cuisine qui prépare ce plat (chaud, froid, bar…). */
  stationId: z.string().nullable().optional(),
});

export const orderItemSchema = z.object({
  menuItemId: z.string().min(1).max(100),
  quantity: z.number().int().min(1).max(99),
  constraints: z.array(z.string().max(200)).max(10).default([]),
});

export const orderSchema = z.object({
  tableNumber: z.number().int().min(1).max(999),
  waiterId: z.string().min(1),
  items: z.array(orderItemSchema).min(1).max(50),
  status: orderStatusSchema,
});

export const createOrderSchema = orderSchema.omit({status: true});

export const updateOrderStatusSchema = z.object({
  expectedStatus: orderStatusSchema,
  requestedStatus: orderStatusSchema,
});

export type Order = z.infer<typeof orderSchema>;
export type OrderItem = z.infer<typeof orderItemSchema>;
export type OrderStatus = z.infer<typeof orderStatusSchema>;
export type MenuItem = z.infer<typeof menuItemSchema>;
export type CreateOrder = z.infer<typeof createOrderSchema>;
export type UpdateOrderStatus = z.infer<typeof updateOrderStatusSchema>;
