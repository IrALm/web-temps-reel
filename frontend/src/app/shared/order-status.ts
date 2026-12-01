import type {OrderStatus} from '@resto/shared';

/**
 * N° court d'une commande, lisible à voix haute : les 4 derniers caractères
 * alphanumériques de son identifiant (« hist-20261104-31 » → « 0431 »).
 * Le même partout : cuisine, salle, chat, tableau du responsable.
 */
export const orderCode = (id: string): string =>
  id
    .replace(/[^a-z0-9]/gi, '')
    .slice(-4)
    .toUpperCase();

export const ORDER_STATUS_META: Record<OrderStatus, {label: string; color: string; bg: string}> = {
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
