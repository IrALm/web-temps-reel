import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {ChatApiService} from './chat-api.service';
import {MenuApiService} from './menu-api.service';
import {OrdersApiService} from './orders-api.service';
import {TablesApiService} from './tables-api.service';
import {UsersApiService} from './users-api.service';

/** Table telle que renvoyée par l'API (dates en chaînes ISO). */
const TABLE = {
  number: 5,
  capacity: 4,
  zone: 'salle',
  x: 0,
  z: 0,
  rotation: 0,
  shape: 'round',
  status: 'occupied',
  guests: 2,
  groupName: null,
  occupiedSince: '2026-11-04T12:00:00.000Z',
  reservationName: null,
  reservationTime: null,
  reservationGuests: null,
  updatedAt: '2026-11-04T12:00:00.000Z',
};

describe('Clients de l’API REST', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting()]});
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  describe('OrdersApiService', () => {
    it('lit le curseur du dernier événement dans l’en-tête X-Event-Cursor', async () => {
      const snapshot = TestBed.inject(OrdersApiService).snapshot();
      http.expectOne('/api/orders').flush([{id: 'o1'}], {headers: {'X-Event-Cursor': '42'}});

      await expect(snapshot).resolves.toEqual({orders: [{id: 'o1'}], cursor: 42});
    });

    it('repart de 0 si l’en-tête manque ou est illisible', async () => {
      const snapshot = TestBed.inject(OrdersApiService).snapshot();
      http.expectOne('/api/orders').flush([], {headers: {'X-Event-Cursor': 'abc'}});

      await expect(snapshot).resolves.toEqual({orders: [], cursor: 0});
    });

    it('demande l’historique d’une période en dates ISO', async () => {
      const from = new Date('2026-10-28T00:00:00Z');
      const to = new Date('2026-11-04T00:00:00Z');
      const history = TestBed.inject(OrdersApiService).history(from, to);
      const req = http.expectOne((r) => r.url === '/api/orders/history');

      expect(req.request.params.get('from')).toBe(from.toISOString());
      expect(req.request.params.get('to')).toBe(to.toISOString());
      req.flush([]);
      await history;
    });

    it('crée une commande et change son statut avec le statut attendu', async () => {
      const api = TestBed.inject(OrdersApiService);

      const created = api.create({tableNumber: 5, items: [{menuItemId: 'steak', quantity: 1, constraints: []}]});
      const post = http.expectOne('/api/orders');
      expect(post.request.method).toBe('POST');
      post.flush({id: 'o1'});
      await created;

      const updated = api.updateStatus('o1', 'pending', 'in_preparation');
      const patch = http.expectOne('/api/orders/o1/status');
      expect(patch.request.body).toEqual({expectedStatus: 'pending', requestedStatus: 'in_preparation'});
      patch.flush({id: 'o1'});
      await updated;
    });
  });

  describe('TablesApiService', () => {
    it('valide les tables reçues et convertit leurs dates', async () => {
      const list = TestBed.inject(TablesApiService).list();
      http.expectOne('/api/tables').flush([TABLE]);

      const [table] = await list;
      expect(table.occupiedSince).toBeInstanceOf(Date);
      expect(table.updatedAt.toISOString()).toBe('2026-11-04T12:00:00.000Z');
    });

    it('rejette une réponse qui ne respecte pas le contrat', async () => {
      const list = TestBed.inject(TablesApiService).list();
      http.expectOne('/api/tables').flush([{number: 'cinq'}]);

      await expect(list).rejects.toBeTruthy();
    });

    it.each([
      [
        'seat',
        (api: TablesApiService) => api.seat(5, 2, 'free', ''),
        'POST',
        '/api/tables/5/seat',
        {guests: 2, expectedStatus: 'free'},
      ],
      ['updateGuests', (api: TablesApiService) => api.updateGuests(5, 3), 'PATCH', '/api/tables/5/guests', {guests: 3}],
      ['release', (api: TablesApiService) => api.release(5), 'POST', '/api/tables/5/release', {}],
      [
        'reserve',
        (api: TablesApiService) => api.reserve(5, 'M. Martin', new Date('2026-11-04T19:30:00Z'), 4),
        'POST',
        '/api/tables/5/reserve',
        {name: 'M. Martin', time: '2026-11-04T19:30:00.000Z', guests: 4},
      ],
      [
        'cancelReservation',
        (api: TablesApiService) => api.cancelReservation(5),
        'POST',
        '/api/tables/5/cancel-reservation',
        {},
      ],
    ])('%s appelle la bonne route et renvoie la table mise à jour', async (_name, call, method, url, body) => {
      const result = call(TestBed.inject(TablesApiService));
      const req = http.expectOne(url);
      expect(req.request.method).toBe(method);
      expect(req.request.body).toEqual(body);
      req.flush(TABLE);

      await expect(result).resolves.toMatchObject({number: 5, status: 'occupied'});
    });
  });

  describe('ChatApiService', () => {
    it('convertit la date du dernier message de chaque conversation', async () => {
      const summary = TestBed.inject(ChatApiService).summary();
      http.expectOne('/api/chat/summary').flush([
        {
          channelId: 'restaurant-general',
          unread: 1,
          lastMessage: {authorId: 'u', content: 'x', createdAt: '2026-11-04T12:00:00Z'},
        },
        {channelId: 'order-o1', unread: 0, lastMessage: null},
      ]);

      const [general, order] = await summary;
      expect(general.lastMessage!.createdAt).toBeInstanceOf(Date);
      expect(order.lastMessage).toBeNull();
    });

    it('lit l’historique et marque un canal lu', async () => {
      const api = TestBed.inject(ChatApiService);

      const history = api.history('restaurant-general');
      http.expectOne('/api/chat/restaurant-general/messages').flush([]);
      await history;

      const read = api.markRead('restaurant-general');
      const req = http.expectOne('/api/chat/restaurant-general/read');
      expect(req.request.method).toBe('POST');
      req.flush(null);
      await read;
    });
  });

  it('MenuApiService et UsersApiService lisent la carte et l’équipe', async () => {
    const menu = TestBed.inject(MenuApiService).list();
    const users = TestBed.inject(UsersApiService).list();
    http.expectOne('/api/menu-items').flush([{id: 'steak'}]);
    http.expectOne('/api/users').flush([{id: 'u'}]);

    await expect(menu).resolves.toEqual([{id: 'steak'}]);
    await expect(users).resolves.toEqual([{id: 'u'}]);
  });
});
