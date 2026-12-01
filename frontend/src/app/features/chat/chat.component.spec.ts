import {CUSTOM_ELEMENTS_SCHEMA, signal} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {DatePipe, NgTemplateOutlet} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {ActivatedRoute, Router, convertToParamMap, provideRouter} from '@angular/router';
import type {SessionUser, UserRole} from '@resto/shared';
import {AuthService} from '../../core/services/auth.service';
import type {ChannelSummary, ChatMessageWithId} from '../../core/services/chat-api.service';
import {ChatSocketService} from '../../core/services/chat-socket.service';
import {OrdersApiService, type OrderWithId} from '../../core/services/orders-api.service';
import {RestaurantService} from '../../core/services/restaurant.service';
import {UsersApiService} from '../../core/services/users-api.service';
import {ChatComponent} from './chat.component';

const USERS: SessionUser[] = [
  {id: 'bob', name: 'Bob Waiter', role: 'waiter'},
  {id: 'ines', name: 'Inès Waiter', role: 'waiter'},
  {id: 'chloe', name: 'Chloe Cook', role: 'cook'},
  {id: 'alice', name: 'Alice Manager', role: 'manager'},
];

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);
const order = (
  id: string,
  tableNumber: number,
  waiterId: string,
  status: OrderWithId['status'],
  minutes = 5,
): OrderWithId => ({
  id,
  tableNumber,
  waiterId,
  status,
  items: [{menuItemId: 'steak', quantity: 1, constraints: []}],
  createdAt: minutesAgo(minutes).toISOString(),
  updatedAt: minutesAgo(minutes).toISOString(),
});

const ORDERS = [
  order('ord-aaaa', 12, 'bob', 'pending', 20),
  order('ord-bbbb', 4, 'ines', 'ready', 10),
  order('ord-cccc', 9, 'bob', 'served', 60),
  order('ord-dddd', 2, 'bob', 'cancelled', 5),
];

const summary = (
  channelId: string,
  unread: number,
  authorId: string,
  content: string,
  minutes: number,
): ChannelSummary => ({
  channelId,
  unread,
  lastMessage: {authorId, content, createdAt: minutesAgo(minutes)},
});

describe('ChatComponent', () => {
  let fixture: ComponentFixture<ChatComponent>;
  let el: HTMLElement;
  let chat: {
    messages: ReturnType<typeof signal<ChatMessageWithId[]>>;
    summaries: ReturnType<typeof signal<Record<string, ChannelSummary>>>;
    orderChanges: ReturnType<typeof signal<number>>;
    joinChannel: ReturnType<typeof vi.fn>;
    leaveChannel: ReturnType<typeof vi.fn>;
    send: ReturnType<typeof vi.fn>;
  };
  let ordersApi: {list: ReturnType<typeof vi.fn>};

  async function render(role: UserRole = 'waiter', channel?: string) {
    const me = USERS.find((u) => u.role === role)!;
    chat = {
      messages: signal([]),
      summaries: signal({}),
      orderChanges: signal(0),
      joinChannel: vi.fn().mockResolvedValue(undefined),
      leaveChannel: vi.fn(),
      send: vi.fn().mockResolvedValue(null),
    };
    ordersApi = {list: vi.fn().mockResolvedValue(ORDERS)};
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {provide: AuthService, useValue: {user: signal(me)}},
        {provide: ChatSocketService, useValue: chat},
        {provide: OrdersApiService, useValue: ordersApi},
        {provide: UsersApiService, useValue: {list: vi.fn().mockResolvedValue(USERS)}},
        {provide: RestaurantService, useValue: {logoUrl: signal(null)}},
        {
          provide: ActivatedRoute,
          useValue: {snapshot: {queryParamMap: convertToParamMap(channel ? {channel} : {})}},
        },
      ],
    });
    // La coquille de l'application (navigation) n'est pas l'objet de ces tests.
    TestBed.overrideComponent(ChatComponent, {
      set: {imports: [FormsModule, DatePipe, NgTemplateOutlet], schemas: [CUSTOM_ELEMENTS_SCHEMA]},
    });
    fixture = TestBed.createComponent(ChatComponent);
    el = fixture.nativeElement;
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(ordersApi.list).toHaveBeenCalled();
    });
    await fixture.whenStable();
  }

  const titles = () => [...el.querySelectorAll('nav.list .c-title')].map((t) => t.textContent!.trim());
  const sections = () => [...el.querySelectorAll('nav.list h2.sec')].map((h) => h.textContent!.trim());
  const conv = (title: string) =>
    [...el.querySelectorAll<HTMLButtonElement>('nav.list .conv')].find(
      (c) => c.querySelector('.c-title')!.textContent!.trim() === title,
    )!;

  describe('liste des conversations', () => {
    it('pour un serveur : général, ses commandes, les autres, et les terminées repliées', async () => {
      await render('waiter');

      expect(sections()).toEqual(['Mes commandes', 'Autres commandes']);
      expect(titles()).toEqual(['Général', 'Table n° 12', 'Table n° 4']);
      // La commande annulée n'a pas de conversation ; la servie est dans « Terminées ».
      const done = el.querySelector<HTMLButtonElement>('.sec-btn')!;
      expect(done.textContent).toContain('Terminées (1)');
      expect(done.getAttribute('aria-expanded')).toBe('false');

      done.click();
      await fixture.whenStable();
      expect(titles()).toContain('Table n° 9');
    });

    it('pour la cuisine : une seule section « Commandes en cours »', async () => {
      await render('cook');
      expect(sections()).toEqual(['Commandes en cours']);
    });

    it('classe les conversations par activité : dernier message, sinon création de la commande', async () => {
      await render('cook');
      // Sans message : la commande la plus récente (table 4, il y a 10 min) d'abord.
      expect(titles()).toEqual(['Général', 'Table n° 4', 'Table n° 12']);

      chat.summaries.set({'order-ord-aaaa': summary('order-ord-aaaa', 1, 'bob', 'Sans sel', 1)});
      await fixture.whenStable();

      expect(titles()).toEqual(['Général', 'Table n° 12', 'Table n° 4']);
    });

    it('montre aperçu, non-lus et référence de commande', async () => {
      await render('waiter');
      chat.summaries.set({
        'order-ord-bbbb': summary('order-ord-bbbb', 2, 'chloe', 'Il manque une assiette', 1),
        'restaurant-general': summary('restaurant-general', 0, 'bob', 'Bonjour', 30),
      });
      await fixture.whenStable();

      expect(titles()).toEqual(['Général', 'Table n° 12', 'Table n° 4']);
      const t4 = conv('Table n° 4');
      expect(t4.querySelector('.c-prev')!.textContent).toBe('Chloe : Il manque une assiette');
      expect(t4.querySelector('.nav-badge')!.getAttribute('aria-label')).toBe('2 messages non lus');
      expect(t4.querySelector('.c-ref')!.textContent).toContain('Commande #BBBB');
      expect(conv('Général').querySelector('.c-prev')!.textContent).toBe('Vous : Bonjour');
      // Sans message, l'aperçu donne l'état de la commande.
      expect(conv('Table n° 12').querySelector('.c-prev')!.textContent).toBe('À préparer');
    });

    it('recharge les commandes à chaque changement signalé en temps réel', async () => {
      await render('waiter');
      ordersApi.list.mockClear();

      chat.orderChanges.set(1);
      await fixture.whenStable();

      expect(ordersApi.list).toHaveBeenCalledTimes(1);
    });
  });

  describe('conversation', () => {
    it('s’ouvre directement depuis un lien (salle 3D) avec l’en-tête de la commande', async () => {
      await render('manager', 'order-ord-aaaa');

      expect(chat.joinChannel).toHaveBeenCalledWith('order-ord-aaaa');
      const head = el.querySelector('.t-head')!;
      expect(head.querySelector('h2')!.textContent).toBe('Table n° 12');
      expect(head.textContent).toContain('Commande #AAAA · À préparer · Bob Waiter');
    });

    it('groupe les messages par jour et nomme l’auteur en tête de série', async () => {
      await render('waiter');
      conv('Général').click();
      await fixture.whenStable();
      const yesterday = new Date(Date.now() - 24 * 3600_000);
      chat.messages.set([
        {id: 'm1', channelId: 'restaurant-general', authorId: 'chloe', content: 'Hier soir', createdAt: yesterday},
        {id: 'm2', channelId: 'restaurant-general', authorId: 'chloe', content: 'Premier', createdAt: minutesAgo(3)},
        {id: 'm3', channelId: 'restaurant-general', authorId: 'chloe', content: 'Second', createdAt: minutesAgo(2)},
        {id: 'm4', channelId: 'restaurant-general', authorId: 'bob', content: 'Bien reçu', createdAt: minutesAgo(1)},
      ]);
      await fixture.whenStable();

      expect([...el.querySelectorAll('.day')].map((d) => d.textContent!.trim())).toEqual(['Hier', "Aujourd'hui"]);
      expect([...el.querySelectorAll('.msg .who')].map((w) => w.textContent)).toEqual(['Chloe Cook', 'Chloe Cook']);
      expect(el.querySelector('.msg:last-child')!.classList).toContain('mine');
    });

    it('invite à écrire le premier message d’une conversation vide', async () => {
      await render('waiter');
      conv('Général').click();
      await fixture.whenStable();

      expect(el.querySelector('.empty-t')!.textContent).toContain('Écrivez le premier.');
    });

    async function openAndType(text: string) {
      await render('waiter');
      conv('Général').click();
      await fixture.whenStable();
      const input = el.querySelector<HTMLInputElement>('.composer input')!;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      await fixture.whenStable();
      return input;
    }

    it('envoie le message puis vide le champ', async () => {
      const input = await openAndType('Table 4 prête ?');

      el.querySelector<HTMLButtonElement>('button[aria-label="Envoyer"]')!.click();
      await fixture.whenStable();

      expect(chat.send).toHaveBeenCalledWith('Table 4 prête ?');
      expect(input.value).toBe('');
    });

    it('garde le brouillon et affiche l’erreur si le serveur refuse', async () => {
      const input = await openAndType('Table 4 prête ?');
      chat.send.mockResolvedValue('Chat déconnecté, réessayez dans un instant.');

      el.querySelector<HTMLButtonElement>('button[aria-label="Envoyer"]')!.click();
      await fixture.whenStable();

      expect(el.querySelector('[role="alert"]')!.textContent).toBe('Chat déconnecté, réessayez dans un instant.');
      expect(input.value).toBe('Table 4 prête ?');
    });

    it('désactive l’envoi d’un message vide', async () => {
      await openAndType('   ');
      expect(el.querySelector<HTMLButtonElement>('button[aria-label="Envoyer"]')!.disabled).toBe(true);
    });

    it('revient à la liste et quitte le canal', async () => {
      await render('waiter', 'restaurant-general');
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

      el.querySelector<HTMLButtonElement>('button[aria-label="Retour aux conversations"]')!.click();
      await fixture.whenStable();

      expect(chat.leaveChannel).toHaveBeenCalled();
      expect(el.querySelector('.t-head')).toBeNull();
      expect(navigate).toHaveBeenCalledWith([], {queryParams: {}, replaceUrl: true});
    });
  });
});
