import {ConflictException, UnprocessableEntityException} from '@nestjs/common';
import {TableService} from './table.service.js';

type Table = {number: number; capacity: number; status: string; reservationName?: string | null};

/** Prisma et EventLogService remplacés par des doublures : on teste uniquement les règles métier. */
function setup(table: Table, {activeOrders = 0, updated = 1} = {}) {
  let current: Table = {...table};
  const prisma = {
    restaurantTable: {
      findUnique: vi.fn().mockImplementation(() => Promise.resolve({...current})),
      updateMany: vi.fn().mockImplementation(({data}) => {
        if (updated) current = {...current, ...data};
        return Promise.resolve({count: updated});
      }),
    },
    order: {count: vi.fn().mockResolvedValue(activeOrders)},
  };
  const eventLog = {publish: vi.fn().mockResolvedValue({})};
  return {service: new TableService(prisma as any, eventLog as any), prisma, eventLog};
}

describe('TableService', () => {
  it('installe des clients sur une table libre et publie table_updated', async () => {
    const {service, eventLog} = setup({number: 5, capacity: 4, status: 'free'});

    const table = await service.seat(5, {guests: 3, expectedStatus: 'free'});

    expect(table.status).toBe('occupied');
    expect(eventLog.publish).toHaveBeenCalledWith(
      'table_updated',
      expect.objectContaining({number: 5, status: 'occupied', guests: 3, action: 'seated'}),
    );
  });

  it('reprend le nom de la réservation quand les clients arrivent', async () => {
    const {service} = setup({number: 6, capacity: 8, status: 'reserved', reservationName: 'M. Martin'});

    const table = (await service.seat(6, {guests: 7, expectedStatus: 'reserved'})) as any;

    expect(table.groupName).toBe('M. Martin');
    expect(table.reservationName).toBeNull();
  });

  it('refuse plus de personnes que la capacité (422)', async () => {
    const {service, prisma} = setup({number: 4, capacity: 2, status: 'free'});

    await expect(service.seat(4, {guests: 3, expectedStatus: 'free'})).rejects.toThrow(
      UnprocessableEntityException,
    );
    expect(prisma.restaurantTable.updateMany).not.toHaveBeenCalled();
  });

  it("renvoie 409 si la table a changé d'état entre-temps", async () => {
    const {service} = setup({number: 5, capacity: 4, status: 'occupied'});

    await expect(service.seat(5, {guests: 2, expectedStatus: 'free'})).rejects.toThrow(ConflictException);
  });

  it('refuse de libérer une table qui a encore des commandes en cours', async () => {
    const {service, prisma} = setup({number: 1, capacity: 4, status: 'occupied'}, {activeOrders: 2});

    await expect(service.release(1)).rejects.toThrow('2 commandes sont encore en cours');
    expect(prisma.restaurantTable.updateMany).not.toHaveBeenCalled();
  });

  it('libère une table sans commande en cours', async () => {
    const {service} = setup({number: 1, capacity: 4, status: 'occupied'});

    const table = await service.release(1);

    expect(table.status).toBe('free');
    expect((table as any).guests).toBe(0);
  });
});
