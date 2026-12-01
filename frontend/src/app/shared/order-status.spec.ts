import {orderStatusSchema} from '@resto/shared';
import {ORDER_STATUS_META, orderCode} from './order-status';

describe('orderCode', () => {
  it('garde les 4 derniers caractères alphanumériques, en majuscules', () => {
    expect(orderCode('hist-20261104-31')).toBe('0431');
    expect(orderCode('clx9abc12def')).toBe('2DEF');
  });

  it('ignore la ponctuation et accepte un identifiant court', () => {
    expect(orderCode('a-b')).toBe('AB');
    expect(orderCode('')).toBe('');
  });
});

describe('ORDER_STATUS_META', () => {
  it('décrit chaque statut connu du contrat partagé', () => {
    for (const status of orderStatusSchema.options) {
      expect(ORDER_STATUS_META[status].label).toBeTruthy();
      expect(ORDER_STATUS_META[status].color).toMatch(/^var\(--/);
    }
  });

  it('affiche les libellés attendus en salle et en cuisine', () => {
    expect(ORDER_STATUS_META.pending.label).toBe('À préparer');
    expect(ORDER_STATUS_META.ready.label).toBe('Prête au passe');
  });
});
