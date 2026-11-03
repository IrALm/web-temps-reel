import {OrderAuthorizationService} from './order-authorization.service.js';

describe('OrderAuthorizationService', () => {
  const auth = new OrderAuthorizationService();

  it('autorise la création au serveur et au responsable seulement', () => {
    expect(auth.canCreate('waiter')).toBe(true);
    expect(auth.canCreate('manager')).toBe(true);
    expect(auth.canCreate('cook')).toBe(false);
  });

  it('confie la préparation à la cuisine', () => {
    expect(auth.canUpdateStatus('cook', 'in_preparation', 'pending')).toBe(true);
    expect(auth.canUpdateStatus('cook', 'ready', 'in_preparation')).toBe(true);
    expect(auth.canUpdateStatus('waiter', 'in_preparation', 'pending')).toBe(false);
    expect(auth.canUpdateStatus('waiter', 'ready', 'in_preparation')).toBe(false);
  });

  it('confie le service au serveur, pas à la cuisine', () => {
    expect(auth.canUpdateStatus('waiter', 'served', 'ready')).toBe(true);
    expect(auth.canUpdateStatus('cook', 'served', 'ready')).toBe(false);
  });

  it("laisse le serveur annuler son « servie », pas la cuisine", () => {
    expect(auth.canUpdateStatus('waiter', 'ready', 'served')).toBe(true);
    expect(auth.canUpdateStatus('cook', 'ready', 'served')).toBe(false);
  });

  it('autorise tout au responsable', () => {
    for (const status of ['in_preparation', 'ready', 'served', 'cancelled'] as const) {
      expect(auth.canUpdateStatus('manager', status)).toBe(true);
    }
  });

  it("réserve l'annulation au responsable", () => {
    expect(auth.canUpdateStatus('cook', 'cancelled', 'pending')).toBe(false);
    expect(auth.canUpdateStatus('waiter', 'cancelled', 'pending')).toBe(false);
  });
});
