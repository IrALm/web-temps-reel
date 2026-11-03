import {OrderAuthorizationService} from './order-authorization.service.js';

describe('OrderAuthorizationService', () => {
  const auth = new OrderAuthorizationService();

  it('autorise la création au serveur et au responsable seulement', () => {
    expect(auth.canCreate('waiter')).toBe(true);
    expect(auth.canCreate('manager')).toBe(true);
    expect(auth.canCreate('cook')).toBe(false);
  });

  it('réserve la préparation et le service à la cuisine et au responsable', () => {
    for (const status of ['in_preparation', 'served'] as const) {
      expect(auth.canUpdateStatus('cook', status)).toBe(true);
      expect(auth.canUpdateStatus('manager', status)).toBe(true);
      expect(auth.canUpdateStatus('waiter', status)).toBe(false);
    }
  });

  it("réserve l'annulation au responsable", () => {
    expect(auth.canUpdateStatus('manager', 'cancelled')).toBe(true);
    expect(auth.canUpdateStatus('cook', 'cancelled')).toBe(false);
    expect(auth.canUpdateStatus('waiter', 'cancelled')).toBe(false);
  });
});
