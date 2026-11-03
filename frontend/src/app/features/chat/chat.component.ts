import {DatePipe} from '@angular/common';
import {Component, OnDestroy, OnInit, computed, effect, inject, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {ActivatedRoute} from '@angular/router';
import type {SessionUser} from '@resto/shared';
import {AuthService} from '../../core/services/auth.service';
import {ChatSocketService} from '../../core/services/chat-socket.service';
import {OrdersApiService, type OrderWithId} from '../../core/services/orders-api.service';
import {UsersApiService} from '../../core/services/users-api.service';
import {AppShellComponent} from '../../shared/app-shell/app-shell.component';

const GENERAL_CHANNEL = 'restaurant-general';
/** Même limite que le schéma serveur (chatMessageCreateCommandSchema). */
export const MAX_MESSAGE_LENGTH = 1000;

@Component({
  selector: 'app-chat',
  imports: [FormsModule, DatePipe, AppShellComponent],
  templateUrl: './chat.component.html',
  styleUrl: './chat.component.css',
})
export class ChatComponent implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  protected readonly chat = inject(ChatSocketService);
  private readonly ordersApi = inject(OrdersApiService);
  private readonly usersApi = inject(UsersApiService);
  private readonly route = inject(ActivatedRoute);

  protected readonly activeChannel = signal(GENERAL_CHANNEL);
  protected draft = '';
  protected readonly maxLength = MAX_MESSAGE_LENGTH;
  protected readonly sendError = signal<string | null>(null);
  protected readonly sending = signal(false);
  private readonly users = signal<SessionUser[]>([]);
  /** Commandes chargées par la page elle-même : elle ne dépend pas de ce que
   * `/orders` a chargé avant (accès direct à /chat ou rechargement). */
  private readonly orders = signal<OrderWithId[]>([]);

  constructor() {
    // Chargement initial, puis rechargement à chaque événement de commande
    // reçu par le socket du chat (nouvelle commande, annulation…).
    effect(() => {
      this.chat.orderChanges();
      void this.ordersApi.list().then((list) => this.orders.set(list)).catch(() => {});
    });
  }

  protected readonly channels = computed(() => [
    {id: GENERAL_CHANNEL, name: 'Général'},
    ...this.orders()
      .filter((o) => o.status !== 'cancelled')
      .map((o) => ({id: `order-${o.id}`, name: `Commande — Table ${o.tableNumber}`})),
  ]);

  async ngOnInit(): Promise<void> {
    this.users.set(await this.usersApi.list());
    // Lien direct vers un canal (depuis la salle 3D) ; le serveur refuse un canal inexistant.
    await this.select(this.route.snapshot.queryParamMap.get('channel') ?? GENERAL_CHANNEL);
  }

  ngOnDestroy(): void {
    this.chat.disconnect();
  }

  protected async select(channelId: string): Promise<void> {
    this.activeChannel.set(channelId);
    await this.chat.joinChannel(channelId);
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
    return this.users().find((u) => u.id === authorId)?.name ?? authorId;
  }

  protected channelName(id: string): string {
    return this.channels().find((c) => c.id === id)?.name ?? id;
  }
}
