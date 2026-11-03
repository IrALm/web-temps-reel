import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {OrderService} from './order.service.js';

/** Prisma et EventLogService remplacés par des doublures : on teste uniquement les règles métier. */
function setup(order: {id: string; tableNumber: number; status: string} | null) {
  const prisma = {
    order: {
      findUnique: vi.fn().mockResolvedValue(order),
      update: vi.fn().mockImplementation(({data}) => Promise.resolve({...order, ...data})),
      create: vi.fn(),
    },
    menuItem: {count: vi.fn()},
  };
  const eventLog = {publish: vi.fn().mockResolvedValue({})};
  return {service: new OrderService(prisma as any, eventLog as any), prisma, eventLog};
}

describe('OrderService.updateStatus', () => {
  it('applique une transition valide et publie un événement', async () => {
    const {service, eventLog} = setup({id: 'o1', tableNumber: 7, status: 'pending'});

    const updated = await service.updateStatus('o1', 'pending', 'in_preparation');

    expect(updated.status).toBe('in_preparation');
    expect(eventLog.publish).toHaveBeenCalledWith('order_status_updated', {
      orderId: 'o1',
      previousStatus: 'pending',
      status: 'in_preparation',
    });
  });

  it('renvoie 409 si la commande a changé entre-temps (concurrence optimiste)', async () => {
    const {service, prisma} = setup({id: 'o1', tableNumber: 7, status: 'cancelled'});

    await expect(service.updateStatus('o1', 'pending', 'in_preparation')).rejects.toThrow(
      ConflictException,
    );
    await expect(service.updateStatus('o1', 'pending', 'in_preparation')).rejects.toThrow(
      'table 7',
    );
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it('renvoie 422 pour une transition interdite', async () => {
    const {service} = setup({id: 'o1', tableNumber: 7, status: 'served'});

    await expect(service.updateStatus('o1', 'served', 'pending')).rejects.toThrow(
      UnprocessableEntityException,
    );
  });

  it('renvoie 404 pour une commande inconnue', async () => {
    const {service} = setup(null);

    await expect(service.updateStatus('x', 'pending', 'served')).rejects.toThrow(NotFoundException);
  });
});

describe('OrderService.create', () => {
  it('refuse une commande contenant un plat inconnu', async () => {
    const {service, prisma} = setup(null);
    prisma.menuItem.count.mockResolvedValue(1);

    await expect(
      service.create({
        tableNumber: 3,
        waiterId: 'w',
        items: [
          {menuItemId: 'connu', quantity: 1, constraints: []},
          {menuItemId: 'inconnu', quantity: 1, constraints: []},
        ],
      }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.order.create).not.toHaveBeenCalled();
  });
});
