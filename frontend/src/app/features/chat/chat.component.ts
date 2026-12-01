import {DatePipe, NgTemplateOutlet, isPlatformBrowser} from '@angular/common';
import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {ActivatedRoute, Router} from '@angular/router';
import type {SessionUser} from '@resto/shared';
import {AuthService} from '../../core/services/auth.service';
import type {ChannelSummary} from '../../core/services/chat-api.service';
import {ChatSocketService} from '../../core/services/chat-socket.service';
import {OrdersApiService, type OrderWithId} from '../../core/services/orders-api.service';
import {RestaurantService} from '../../core/services/restaurant.service';
import {UsersApiService} from '../../core/services/users-api.service';
import {AppShellComponent} from '../../shared/app-shell/app-shell.component';
import {ORDER_STATUS_META, orderCode} from '../../shared/order-status';

const GENERAL_CHANNEL = 'restaurant-general';
/** Même limite que le schéma serveur (chatMessageCreateCommandSchema). */
export const MAX_MESSAGE_LENGTH = 1000;

/** Une conversation de la liste. */
interface Conv {
  id: string;
  general: boolean;
  title: string;
  /** « Commande #A47C » (vide pour le canal général). */
  ref: string;
  table: number | null;
  order: OrderWithId | null;
  mine: boolean;
  done: boolean;
  summary: ChannelSummary | null;
  activity: number;
}

type Row =
  | {kind: 'day'; key: string; label: string}
  | {kind: 'msg'; key: string; mine: boolean; first: boolean; author: string; content: string; at: Date};

/** 4 derniers caractères de l'identifiant, en majuscules. */
export const shortRef = orderCode;

/**
 * Messagerie d'équipe façon WhatsApp : liste des conversations (général + une par
 * commande) avec aperçu, heure et non-lus, puis fil de discussion en bulles.
 * Sur mobile, la liste et la conversation s'affichent chacune en plein écran.
 */
@Component({
  selector: 'app-chat',
  imports: [FormsModule, DatePipe, NgTemplateOutlet, AppShellComponent],
  templateUrl: './chat.component.html',
  styleUrl: './chat.component.css',
})
export class ChatComponent implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  protected readonly chat = inject(ChatSocketService);
  protected readonly restaurant = inject(RestaurantService);
  private readonly ordersApi = inject(OrdersApiService);
  private readonly usersApi = inject(UsersApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Conversation ouverte (null : liste seule, sur mobile). */
  protected readonly activeChannel = signal<string | null>(null);
  protected readonly showDone = signal(false);
  protected draft = '';
  protected readonly maxLength = MAX_MESSAGE_LENGTH;
  protected readonly sendError = signal<string | null>(null);
  protected readonly sending = signal(false);
  private readonly users = signal<SessionUser[]>([]);
  private readonly orders = signal<OrderWithId[]>([]);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');

  constructor() {
    // Chargement initial, puis à chaque création / changement de statut de commande.
    effect(() => {
      this.chat.orderChanges();
      void this.ordersApi
        .list()
        .then((list) => this.orders.set(list))
        .catch(() => {});
    });
    // Défile en bas à chaque nouveau message.
    effect(() => {
      this.chat.messages();
      setTimeout(() => {
        const el = this.scroller()?.nativeElement;
        if (el) el.scrollTop = el.scrollHeight;
      });
    });
  }

  private readonly convs = computed<Conv[]>(() => {
    const sums = this.chat.summaries();
    const me = this.auth.user()?.id;
    const at = (s: ChannelSummary | undefined, fallback: number) =>
      s?.lastMessage ? s.lastMessage.createdAt.getTime() : fallback;
    const general: Conv = {
      id: GENERAL_CHANNEL,
      general: true,
      title: 'Général',
      ref: '',
      table: null,
      order: null,
      mine: false,
      done: false,
      summary: sums[GENERAL_CHANNEL] ?? null,
      activity: at(sums[GENERAL_CHANNEL], 0),
    };
    const orders = this.orders()
      .filter((o) => o.status !== 'cancelled')
      .map<Conv>((o) => {
        const id = `order-${o.id}`;
        return {
          id,
          general: false,
          title: `Table n° ${o.tableNumber}`,
          ref: `Commande #${shortRef(o.id)}`,
          table: o.tableNumber,
          order: o,
          mine: o.waiterId === me,
          done: o.status === 'served',
          summary: sums[id] ?? null,
          activity: at(sums[id], new Date(o.createdAt).getTime()),
        };
      })
      .sort((a, b) => b.activity - a.activity);
    return [general, ...orders];
  });

  /** Sections de la liste : celles du serveur en premier, puis les autres, puis « Terminées ». */
  protected readonly sections = computed(() => {
    const list = this.convs();
    const active = list.filter((c) => !c.general && !c.done);
    const waiter = this.auth.user()?.role === 'waiter';
    const out: {title: string; items: Conv[]}[] = [{title: '', items: list.filter((c) => c.general)}];
    if (waiter) {
      out.push({title: 'Mes commandes', items: active.filter((c) => c.mine)});
      out.push({title: 'Autres commandes', items: active.filter((c) => !c.mine)});
    } else {
      out.push({title: 'Commandes en cours', items: active});
    }
    return out.filter((s) => s.items.length > 0);
  });
  protected readonly done = computed(() => this.convs().filter((c) => c.done));
  protected readonly doneUnread = computed(() => this.done().reduce((n, c) => n + (c.summary?.unread ?? 0), 0));

  protected readonly active = computed(() => this.convs().find((c) => c.id === this.activeChannel()) ?? null);

  /** Messages regroupés par jour, avec le nom de l'auteur en tête de chaque série. */
  protected readonly rows = computed<Row[]>(() => {
    const rows: Row[] = [];
    let day = '';
    let prevAuthor = '';
    for (const m of this.chat.messages()) {
      const at = new Date(m.createdAt);
      const d = at.toDateString();
      if (d !== day) {
        day = d;
        prevAuthor = '';
        rows.push({kind: 'day', key: `d-${d}`, label: this.dayLabel(at)});
      }
      rows.push({
        kind: 'msg',
        key: m.id,
        mine: this.isMine(m.authorId),
        first: m.authorId !== prevAuthor,
        author: this.authorName(m.authorId),
        content: m.content,
        at,
      });
      prevAuthor = m.authorId;
    }
    return rows;
  });

  async ngOnInit(): Promise<void> {
    void this.usersApi
      .list()
      .then((u) => this.users.set(u))
      .catch(() => {});
    // Lien direct vers une conversation (depuis la salle 3D) ; sinon, sur grand écran, le canal général.
    const wanted = this.route.snapshot.queryParamMap.get('channel');
    const wide = this.browser && window.matchMedia?.('(min-width: 861px)').matches;
    if (wanted) await this.select(wanted);
    else if (wide) await this.select(GENERAL_CHANNEL);
  }

  ngOnDestroy(): void {
    // Le socket reste ouvert (compteurs de non-lus sur les autres écrans).
    this.chat.leaveChannel();
  }

  protected async select(channelId: string): Promise<void> {
    this.activeChannel.set(channelId);
    this.sendError.set(null);
    await this.chat.joinChannel(channelId);
  }

  /** Retour à la liste (mobile). */
  protected back(): void {
    this.activeChannel.set(null);
    this.chat.leaveChannel();
    void this.router.navigate([], {queryParams: {}, replaceUrl: true});
  }

  /** Le brouillon n'est vidé qu'une fois le message accepté par le serveur. */
  protected async send(): Promise<void> {
    if (!this.draft.trim() || this.sending()) return;
    this.sending.set(true);
    this.sendError.set(null);
    const error = await this.chat.send(this.draft);
    this.sending.set(false);
    if (error) {
      this.sendError.set(error);
    } else {
      this.draft = '';
    }
  }

  protected isMine(authorId: string): boolean {
    return authorId === this.auth.user()?.id;
  }

  protected authorName(authorId: string): string {
    if (this.isMine(authorId)) return 'Vous';
    return this.users().find((u) => u.id === authorId)?.name ?? 'Équipe';
  }

  private firstName(authorId: string): string {
    return this.isMine(authorId) ? 'Vous' : this.authorName(authorId).split(' ')[0];
  }

  /** Aperçu sous le titre : dernier message, sinon l'état de la commande. */
  protected preview(c: Conv): string {
    const last = c.summary?.lastMessage;
    if (last) return `${this.firstName(last.authorId)} : ${last.content}`;
    if (c.general) return "Messages pour toute l'équipe";
    return c.order ? ORDER_STATUS_META[c.order.status].label : '';
  }

  protected statusLabel(c: Conv): string {
    return c.order ? ORDER_STATUS_META[c.order.status].label : '';
  }

  protected waiterName(c: Conv): string {
    return c.order ? this.authorName(c.order.waiterId) : '';
  }

  /** Heure du dernier message : « 14:32 », « Hier » ou « 12/10 ». */
  protected when(c: Conv): string {
    const at = c.summary?.lastMessage?.createdAt;
    if (!at) return '';
    const now = new Date();
    if (at.toDateString() === now.toDateString()) {
      return at.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'});
    }
    const y = new Date(now);
    y.setDate(now.getDate() - 1);
    if (at.toDateString() === y.toDateString()) return 'Hier';
    return at.toLocaleDateString('fr-FR', {day: '2-digit', month: '2-digit'});
  }

  protected unreadLabel(n: number): string {
    return n === 1 ? '1 message non lu' : `${n} messages non lus`;
  }

  private dayLabel(at: Date): string {
    const now = new Date();
    if (at.toDateString() === now.toDateString()) return "Aujourd'hui";
    const y = new Date(now);
    y.setDate(now.getDate() - 1);
    if (at.toDateString() === y.toDateString()) return 'Hier';
    return at.toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long'});
  }
}
