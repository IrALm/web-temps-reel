import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {OrderService} from './order.service.js';

/** Prisma et EventLogService remplacés par des doublures : on teste uniquement les règles métier. */
function setup(order: {id: string; tableNumber: number; status: string; updatedAt?: Date} | null) {
  // Ligne « en base » : modifiée seulement si l'écriture conditionnelle correspond.
  let row = order ? {updatedAt: new Date(), ...order} : null;
  const prisma = {
    order: {
      findUnique: vi.fn().mockImplementation(() => Promise.resolve(row && {...row})),
      findUniqueOrThrow: vi.fn().mockImplementation(() => Promise.resolve({...row})),
      updateMany: vi.fn().mockImplementation(({where, data}) => {
        const matches = row && row.status === where.status && row.updatedAt.getTime() === where.updatedAt.getTime();
        if (matches) row = {...row!, ...data, updatedAt: new Date()};
        return Promise.resolve({count: matches ? 1 : 0});
      }),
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
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });

  it('renvoie 422 pour une transition interdite', async () => {
    const {service} = setup({id: 'o1', tableNumber: 7, status: 'served'});

    await expect(service.updateStatus('o1', 'served', 'pending')).rejects.toThrow(
      UnprocessableEntityException,
    );
  });

  it('fait passer une commande prête à servie', async () => {
    const {service} = setup({id: 'o1', tableNumber: 7, status: 'ready'});

    await expect(service.updateStatus('o1', 'ready', 'served')).resolves.toMatchObject({status: 'served'});
  });

  it("refuse de servir une commande qui n'est pas prête", async () => {
    const {service} = setup({id: 'o1', tableNumber: 7, status: 'in_preparation'});

    await expect(service.updateStatus('o1', 'in_preparation', 'served')).rejects.toThrow(
      UnprocessableEntityException,
    );
  });

  it('permet d’annuler un « servie » juste après', async () => {
    const {service} = setup({id: 'o1', tableNumber: 7, status: 'served', updatedAt: new Date(Date.now() - 10_000)});

    await expect(service.updateStatus('o1', 'served', 'ready')).resolves.toMatchObject({status: 'ready'});
  });

  it('refuse d’annuler un « servie » trop ancien', async () => {
    const {service, prisma} = setup({id: 'o1', tableNumber: 7, status: 'served', updatedAt: new Date(Date.now() - 60_000)});

    await expect(service.updateStatus('o1', 'served', 'ready')).rejects.toThrow(/Trop tard/);
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });

  it('renvoie 404 pour une commande inconnue', async () => {
    const {service} = setup(null);

    await expect(service.updateStatus('x', 'pending', 'served')).rejects.toThrow(NotFoundException);
  });

  it('renvoie 409 si la commande change entre la lecture et l’écriture (course perdue)', async () => {
    const {service, prisma, eventLog} = setup({id: 'o1', tableNumber: 7, status: 'pending'});
    // Une autre requête annule la commande juste après notre lecture.
    prisma.order.updateMany.mockResolvedValueOnce({count: 0});
    prisma.order.findUnique
      .mockResolvedValueOnce({id: 'o1', tableNumber: 7, status: 'pending', updatedAt: new Date()})
      .mockResolvedValueOnce({id: 'o1', tableNumber: 7, status: 'cancelled', updatedAt: new Date()});

    const attempt = service.updateStatus('o1', 'pending', 'in_preparation');

    await expect(attempt).rejects.toThrow(ConflictException);
    await expect(attempt).rejects.toThrow('« Annulée »');
    expect(eventLog.publish).not.toHaveBeenCalled();
  });

  it('renvoie 404 si la commande disparaît entre la lecture et l’écriture', async () => {
    const {service, prisma} = setup({id: 'o1', tableNumber: 7, status: 'pending'});
    prisma.order.updateMany.mockResolvedValueOnce({count: 0});
    prisma.order.findUnique
      .mockResolvedValueOnce({id: 'o1', tableNumber: 7, status: 'pending', updatedAt: new Date()})
      .mockResolvedValueOnce(null);

    await expect(service.updateStatus('o1', 'pending', 'in_preparation')).rejects.toThrow(NotFoundException);
  });

  it('n’écrit que sur la version lue (statut et date de mise à jour)', async () => {
    const updatedAt = new Date('2026-11-04T12:00:00Z');
    const {service, prisma} = setup({id: 'o1', tableNumber: 7, status: 'pending', updatedAt});

    await service.updateStatus('o1', 'pending', 'in_preparation');

    expect(prisma.order.updateMany).toHaveBeenCalledWith({
      where: {id: 'o1', status: 'pending', updatedAt},
      data: {status: 'in_preparation'},
    });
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
