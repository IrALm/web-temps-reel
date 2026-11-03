import type {OrderStatus} from '@resto/shared';

export const ORDER_STATUS_META: Record<
  OrderStatus,
  {label: string; color: string; bg: string}
> = {
  pending: {label: 'À préparer', color: 'var(--pending)', bg: 'var(--pending-bg)'},
  in_preparation: {
    label: 'En préparation',
    color: 'var(--prep)',
    bg: 'var(--prep-bg)',
  },
  ready: {label: 'Prête au passe', color: 'var(--ok)', bg: 'var(--ok-soft)'},
  served: {label: 'Servie', color: 'var(--muted)', bg: 'var(--surface-2)'},
  cancelled: {
    label: 'Annulée',
    color: 'var(--cancelled)',
    bg: 'var(--cancelled-bg)',
  },
};
