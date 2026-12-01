import {TestBed} from '@angular/core/testing';
import {FakeSocket, events} from '../../../testing/fake-socket';
import {AuthService} from './auth.service';
import {NetworkMonitorService} from './network-monitor.service';
import {OrdersApiService, type OrderWithId} from './orders-api.service';
import {RealtimeOrdersService} from './realtime-orders.service';

vi.mock('socket.io-client', () => ({io: () => FakeSocket.create()}));

const MODE_KEY = 'resto-commande:mode';

const EXISTING: OrderWithId = {
  id: 'o-existing',
  tableNumber: 3,
  waiterId: 'seed-waiter',
  items: [{menuItemId: 'cafe', quantity: 1, constraints: []}],
  status: 'in_preparation',
  createdAt: '2026-11-04T11:00:00.000Z',
  updatedAt: '2026-11-04T11:00:00.000Z',
};

/** WebSocket natif simulé. */
class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: {data: string}) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(readonly url: string) {
    FakeWebSocket.instances.push(this);
  }
  close() {
    this.closed = true;
  }
  open() {
    this.onopen?.();
  }
  push(data: unknown) {
    this.onmessage?.({data: JSON.stringify(data)});
  }
  /** Fermeture côté serveur (ou upgrade refusé si la connexion n'a jamais été ouverte). */
  drop() {
    this.onclose?.();
  }
}

/** EventSource simulé (SSE). */
class FakeEventSource {
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];
  readyState = 1;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  private readonly listeners = new Map<string, ((e: {data: string}) => void)[]>();
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, fn: (e: {data: string}) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  close() {
    this.closed = true;
    this.readyState = FakeEventSource.CLOSED;
  }
  push(type: string, data: unknown) {
    for (const fn of this.listeners.get(type) ?? []) fn({data: JSON.stringify(data)});
  }
  /** Réponse non-200 (ex. 401) : EventSource abandonne définitivement. */
  failForGood() {
    this.readyState = FakeEventSource.CLOSED;
    this.onerror?.();
  }
}

const jsonResponse = (status: number, body: unknown) =>
  ({status, ok: status >= 200 && status < 300, json: async () => body}) as Response;

/** fetch qui reste en attente jusqu'à l'annulation (requête de long polling ouverte). */
const pendingUntilAbort = (_url: string, init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) =>
    init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))),
  );

describe('RealtimeOrdersService', () => {
  let ordersApi: {snapshot: ReturnType<typeof vi.fn>; list: ReturnType<typeof vi.fn>};
  let auth: {recoverSession: ReturnType<typeof vi.fn>};
  let fetchMock: ReturnType<typeof vi.fn>;

  function create(): RealtimeOrdersService {
    TestBed.configureTestingModule({
      providers: [
        {provide: OrdersApiService, useValue: ordersApi},
        {provide: AuthService, useValue: auth},
      ],
    });
    return TestBed.inject(RealtimeOrdersService);
  }

  beforeEach(() => {
    FakeSocket.reset();
    FakeWebSocket.instances = [];
    FakeEventSource.instances = [];
    ordersApi = {
      snapshot: vi.fn().mockResolvedValue({orders: [EXISTING], cursor: 5}),
      list: vi.fn().mockResolvedValue([EXISTING]),
    };
    auth = {recoverSession: vi.fn().mockResolvedValue(true)};
    fetchMock = vi.fn();
    vi.stubGlobal('WebSocket', FakeWebSocket);
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    TestBed.inject(RealtimeOrdersService).teardown();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    localStorage.clear();
  });

  describe('mode mémorisé', () => {
    it('utilise WebSocket par défaut', () => {
      expect(create().mode()).toBe('websocket');
    });

    it('reprend le mode choisi précédemment', () => {
      localStorage.setItem(MODE_KEY, 'sse');
      expect(create().mode()).toBe('sse');
    });

    it('ignore une valeur stockée inconnue', () => {
      localStorage.setItem(MODE_KEY, 'pigeon-voyageur');
      expect(create().mode()).toBe('websocket');
    });

    it('enregistre le nouveau mode et vide le journal réseau', async () => {
      const service = create();
      const monitor = TestBed.inject(NetworkMonitorService);
      monitor.record({strategy: 'polling', kind: 'request', label: 'ancien', latencyMs: 1, status: '200'});

      await service.setMode('sse');

      expect(localStorage.getItem(MODE_KEY)).toBe('sse');
      expect(monitor.entries()).toEqual([]);
    });
  });

  describe('WebSocket natif', () => {
    async function connected() {
      const service = create();
      await service.setMode('websocket');
      await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
      const ws = FakeWebSocket.instances[0];
      ws.open();
      return {service, ws};
    }

    it("charge l'état actuel puis ouvre le flux à partir de son curseur", async () => {
      const {service, ws} = await connected();

      expect(service.orders()).toEqual([EXISTING]);
      expect(ws.url).toMatch(/^ws:\/\/.+\/ws\/orders\?after=5$/);
    });

    it('ajoute une commande créée en tête de liste, une seule fois', async () => {
      const {service, ws} = await connected();

      ws.push(events.orderCreated(6, 'o-new'));
      ws.push(events.orderCreated(6, 'o-new')); // doublon (rejeu)

      expect(service.orders().map((o) => o.id)).toEqual(['o-new', 'o-existing']);
      expect(service.orders()[0]).toMatchObject({tableNumber: 7, status: 'pending'});
    });

    it('applique un changement de statut', async () => {
      const {service, ws} = await connected();

      ws.push(events.orderStatusUpdated(6, 'o-existing', 'ready', 'in_preparation'));

      expect(service.orders()[0].status).toBe('ready');
    });

    it('ignore un message qui ne respecte pas le contrat', async () => {
      const {service, ws} = await connected();

      ws.push({type: 'inconnu'});
      ws.push(events.orderCreated(6, '')); // orderId vide : rejeté par le schéma

      expect(service.orders()).toEqual([EXISTING]);
    });

    it('mesure la latence de chaque événement poussé', async () => {
      const {ws} = await connected();

      ws.push(events.orderCreated(6, 'o-new', 7, new Date(Date.now() - 120)));

      const entry = TestBed.inject(NetworkMonitorService)
        .entries()
        .find((e) => e.kind === 'event');
      expect(entry).toMatchObject({strategy: 'websocket', status: 'push', label: 'order:created'});
      expect(entry!.latencyMs).toBeGreaterThanOrEqual(120);
    });

    it('upgrade refusé (401) : refresh puis une seule nouvelle tentative, au dernier curseur', async () => {
      const service = create();
      await service.setMode('websocket');
      await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));

      FakeWebSocket.instances[0].drop(); // fermé sans jamais s'ouvrir
      await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2));
      expect(auth.recoverSession).toHaveBeenCalledTimes(1);
      expect(FakeWebSocket.instances[1].url).toMatch(/after=5$/);

      FakeWebSocket.instances[1].drop(); // nouvel échec : on abandonne
      await Promise.resolve();
      expect(FakeWebSocket.instances).toHaveLength(2);
      expect(auth.recoverSession).toHaveBeenCalledTimes(1);
    });

    it('ne se reconnecte pas si la session ne peut pas être renouvelée', async () => {
      auth.recoverSession.mockResolvedValue(false);
      const service = create();
      await service.setMode('websocket');
      await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));

      FakeWebSocket.instances[0].drop();
      await vi.waitFor(() => expect(auth.recoverSession).toHaveBeenCalled());

      expect(FakeWebSocket.instances).toHaveLength(1);
    });

    it('un changement de mode ferme la connexion précédente et repart de zéro', async () => {
      const {service, ws} = await connected();
      fetchMock.mockImplementation(pendingUntilAbort);

      await service.setMode('long-polling');

      expect(ws.closed).toBe(true);
      expect(service.mode()).toBe('long-polling');
    });

    it('repart du début du journal si le chargement initial échoue', async () => {
      ordersApi.snapshot.mockRejectedValue(new Error('hors ligne'));
      const service = create();

      await service.setMode('websocket');
      await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));

      expect(FakeWebSocket.instances[0].url).toMatch(/after=0$/);
      expect(service.orders()).toEqual([]);
    });
  });

  describe('SSE', () => {
    it('applique les événements nommés et rouvre le flux au dernier curseur après un 401', async () => {
      const service = create();
      await service.setMode('sse');
      await vi.waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
      const es = FakeEventSource.instances[0];
      expect(es.url).toBe('/api/orders/stream?after=5');

      es.push('order:created', events.orderCreated(8, 'o-sse'));
      expect(service.orders()[0].id).toBe('o-sse');

      es.failForGood();
      await vi.waitFor(() => expect(FakeEventSource.instances).toHaveLength(2));
      expect(auth.recoverSession).toHaveBeenCalledTimes(1);
      expect(FakeEventSource.instances[1].url).toBe('/api/orders/stream?after=8');
    });

    it('laisse EventSource se reconnecter seul sur une simple coupure', async () => {
      const service = create();
      await service.setMode('sse');
      await vi.waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));

      FakeEventSource.instances[0].onerror?.(); // readyState toujours ouvert/en reconnexion

      expect(auth.recoverSession).not.toHaveBeenCalled();
      expect(FakeEventSource.instances).toHaveLength(1);
    });
  });

  describe('Polling', () => {
    it('interroge /api/orders toutes les 4 secondes et s’arrête au changement de mode', async () => {
      vi.useFakeTimers();
      fetchMock.mockResolvedValue(jsonResponse(200, [EXISTING]));
      const service = create();

      await service.setMode('polling');
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][0]).toBe('/api/orders');
      expect(service.orders()).toEqual([EXISTING]);

      await vi.advanceTimersByTimeAsync(4000);
      expect(fetchMock).toHaveBeenCalledTimes(2);

      service.teardown();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('renouvelle la session sur un 401 sans écraser la liste', async () => {
      vi.useFakeTimers();
      fetchMock.mockResolvedValue(jsonResponse(401, null));
      const service = create();

      await service.setMode('polling');
      await vi.advanceTimersByTimeAsync(0);

      expect(auth.recoverSession).toHaveBeenCalledTimes(1);
      expect(service.orders()).toEqual([]);
    });

    it('journalise une erreur réseau', async () => {
      vi.useFakeTimers();
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
      const service = create();

      await service.setMode('polling');
      await vi.advanceTimersByTimeAsync(0);

      expect(TestBed.inject(NetworkMonitorService).entries()[0]).toMatchObject({
        strategy: 'polling',
        kind: 'error',
        status: 'network_error',
      });
    });
  });

  describe('Long polling', () => {
    it('enchaîne les requêtes en avançant le curseur', async () => {
      fetchMock
        .mockResolvedValueOnce(jsonResponse(200, [events.orderCreated(7, 'o-lp')]))
        .mockImplementation(pendingUntilAbort);
      const service = create();

      await service.setMode('long-polling');
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

      expect(fetchMock.mock.calls[0][0]).toBe('/api/orders/updates?after=5');
      expect(fetchMock.mock.calls[1][0]).toBe('/api/orders/updates?after=7');
      expect(service.orders().map((o) => o.id)).toEqual(['o-lp', 'o-existing']);
    });

    it('arrête la boucle si la session est définitivement perdue', async () => {
      auth.recoverSession.mockResolvedValue(false);
      fetchMock.mockResolvedValue(jsonResponse(401, null));
      const service = create();

      await service.setMode('long-polling');
      await vi.waitFor(() => expect(auth.recoverSession).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 20));

      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('Socket.IO', () => {
    it('recharge la liste à chaque connexion et applique les événements', async () => {
      const service = create();
      await service.setMode('socketio');
      const socket = FakeSocket.last();

      socket.simulateConnect();
      await vi.waitFor(() => expect(service.orders()).toEqual([EXISTING]));
      socket.serverEmit('order:status-updated', events.orderStatusUpdated(9, 'o-existing', 'ready'));

      expect(service.orders()[0].status).toBe('ready');
      expect(ordersApi.list).toHaveBeenCalledTimes(1);
    });

    it('handshake refusé : refresh puis reconnexion manuelle', async () => {
      const service = create();
      await service.setMode('socketio');
      const socket = FakeSocket.last();

      socket.serverEmit('connect_error', new Error('unauthorized'));

      await vi.waitFor(() => expect(socket.connectCalls).toBe(1));
      expect(auth.recoverSession).toHaveBeenCalledTimes(1);
    });

    it('ferme le socket au changement de mode', async () => {
      const service = create();
      await service.setMode('socketio');
      const socket = FakeSocket.last();

      service.teardown();

      expect(socket.closed).toBe(true);
    });
  });
});
