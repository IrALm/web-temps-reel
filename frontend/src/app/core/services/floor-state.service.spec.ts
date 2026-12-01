import {TestBed} from '@angular/core/testing';
import type {RestaurantTable} from '@resto/shared';
import {FakeSocket, events} from '../../../testing/fake-socket';
import {AuthService} from './auth.service';
import {FloorStateService, type FloorEvent} from './floor-state.service';
import {OrdersApiService, type OrderWithId} from './orders-api.service';
import {TablesApiService} from './tables-api.service';

vi.mock('socket.io-client', () => ({io: () => FakeSocket.create()}));

const table = (number: number, overrides: Partial<RestaurantTable> = {}): RestaurantTable => ({
  number,
  capacity: 4,
  zone: 'salle',
  x: 0,
  z: 0,
  rotation: 0,
  shape: 'round',
  status: 'free',
  guests: 0,
  groupName: null,
  occupiedSince: null,
  reservationName: null,
  reservationTime: null,
  reservationGuests: null,
  updatedAt: new Date('2026-11-04T12:00:00Z'),
  ...overrides,
});

const ORDER: OrderWithId = {
  id: 'o1',
  tableNumber: 5,
  waiterId: 'seed-waiter',
  items: [{menuItemId: 'steak', quantity: 1, constraints: []}],
  status: 'pending',
  createdAt: '2026-11-04T12:00:00.000Z',
  updatedAt: '2026-11-04T12:00:00.000Z',
};

/** Événement `table:updated` tel que diffusé par le backend. */
const tableUpdated = (t: RestaurantTable, action = 'seated') => ({
  ...t,
  updatedAt: t.updatedAt.toISOString(),
  action,
  eventId: 1,
  createdAt: new Date().toISOString(),
});

describe('FloorStateService', () => {
  let tablesApi: {list: ReturnType<typeof vi.fn>};
  let ordersApi: {list: ReturnType<typeof vi.fn>};
  let auth: {recoverSession: ReturnType<typeof vi.fn>};
  let received: FloorEvent[];

  function create() {
    TestBed.configureTestingModule({
      providers: [
        {provide: TablesApiService, useValue: tablesApi},
        {provide: OrdersApiService, useValue: ordersApi},
        {provide: AuthService, useValue: auth},
      ],
    });
    const service = TestBed.inject(FloorStateService);
    service.events.subscribe((e) => received.push(e));
    return service;
  }

  async function live() {
    const service = create();
    service.connect();
    const socket = FakeSocket.last();
    socket.simulateConnect();
    await vi.waitFor(() => expect(service.loaded()).toBe(true));
    return {service, socket};
  }

  beforeEach(() => {
    FakeSocket.reset();
    received = [];
    tablesApi = {list: vi.fn().mockResolvedValue([table(5), table(2)])};
    ordersApi = {list: vi.fn().mockResolvedValue([ORDER])};
    auth = {recoverSession: vi.fn().mockResolvedValue(true)};
  });

  describe('connexion et resynchronisation', () => {
    it("charge tables et commandes par l'API à la connexion", async () => {
      const {service} = await live();

      expect(service.connection()).toBe('live');
      expect(service.tables().map((t) => t.number)).toEqual([5, 2]);
      expect(service.orders()).toEqual([ORDER]);
    });

    it("n'ouvre qu'un seul socket même si connect() est rappelé", () => {
      const service = create();
      service.connect();
      service.connect();
      expect(FakeSocket.instances).toHaveLength(1);
    });

    it('recharge tout après une reconnexion', async () => {
      const {service, socket} = await live();

      socket.simulateDisconnect();
      expect(service.connection()).toBe('reconnecting');

      socket.simulateConnect();
      await vi.waitFor(() => expect(tablesApi.list).toHaveBeenCalledTimes(2));
      expect(service.connection()).toBe('live');
    });

    it("reste non chargé si l'API ne répond pas", async () => {
      tablesApi.list.mockRejectedValue(new Error('hors ligne'));
      const service = create();
      service.connect();
      FakeSocket.last().simulateConnect();

      await vi.waitFor(() => expect(tablesApi.list).toHaveBeenCalled());
      expect(service.loaded()).toBe(false);
    });

    it('handshake refusé : refresh de session puis reconnexion', async () => {
      const service = create();
      service.connect();
      const socket = FakeSocket.last();

      socket.serverEmit('connect_error', new Error('unauthorized'));

      expect(service.connection()).toBe('reconnecting');
      await vi.waitFor(() => expect(socket.connectCalls).toBe(1));
    });

    it('disconnect() ferme le socket et permet une nouvelle connexion', async () => {
      const {service, socket} = await live();

      service.disconnect();
      service.connect();

      expect(socket.closed).toBe(true);
      expect(FakeSocket.instances).toHaveLength(2);
      expect(service.connection()).toBe('connecting');
    });
  });

  describe('tables', () => {
    it('applique table:updated et prévient la scène 3D', async () => {
      const {service, socket} = await live();
      const seated = table(5, {status: 'occupied', guests: 3, updatedAt: new Date('2026-11-04T12:05:00Z')});

      socket.serverEmit('table:updated', tableUpdated(seated));

      expect(service.tables().find((t) => t.number === 5)).toMatchObject({status: 'occupied', guests: 3});
      expect(received).toEqual([{kind: 'table', table: 5, action: 'seated'}]);
    });

    it('ignore un état plus ancien que celui déjà connu (événements dans le désordre)', async () => {
      const {service, socket} = await live();
      service.applyTable(table(5, {status: 'occupied', updatedAt: new Date('2026-11-04T12:10:00Z')}));

      socket.serverEmit(
        'table:updated',
        tableUpdated(table(5, {status: 'free', updatedAt: new Date('2026-11-04T12:05:00Z')}), 'released'),
      );

      expect(service.tables().find((t) => t.number === 5)!.status).toBe('occupied');
    });

    it('insère une nouvelle table à sa place (tri par numéro)', async () => {
      const {service} = await live();
      service.tables.set([table(2), table(5)]);

      service.applyTable(table(3));

      expect(service.tables().map((t) => t.number)).toEqual([2, 3, 5]);
    });

    it('ignore un événement de table invalide', async () => {
      const {service, socket} = await live();

      socket.serverEmit('table:updated', {number: 5});

      expect(service.tables().find((t) => t.number === 5)!.status).toBe('free');
      expect(received).toEqual([]);
    });
  });

  describe('commandes', () => {
    it('ajoute une commande créée (une seule fois) et prévient la scène', async () => {
      const {service, socket} = await live();

      socket.serverEmit('order:created', events.orderCreated(2, 'o2', 7));
      socket.serverEmit('order:created', events.orderCreated(2, 'o2', 7));

      expect(service.orders().map((o) => o.id)).toEqual(['o2', 'o1']);
      expect(received).toEqual([
        {kind: 'order', table: 7, status: 'pending'},
        {kind: 'order', table: 7, status: 'pending'},
      ]);
    });

    it('met à jour le statut avec le numéro de table de la commande', async () => {
      const {service, socket} = await live();

      socket.serverEmit('order:status-updated', events.orderStatusUpdated(3, 'o1', 'ready'));

      expect(service.orders()[0].status).toBe('ready');
      expect(received).toEqual([{kind: 'order', table: 5, status: 'ready'}]);
    });

    it("ne prévient pas la scène pour une commande qu'elle ne connaît pas", async () => {
      const {socket} = await live();

      socket.serverEmit('order:status-updated', events.orderStatusUpdated(3, 'inconnue', 'ready'));

      expect(received).toEqual([]);
    });
  });
});
