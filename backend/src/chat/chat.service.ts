import {Injectable} from '@nestjs/common';
import type {ChatMessage} from '@resto/shared';
import {EventLogService} from '../events/event-log.service.js';
import {PrismaService} from '../prisma/prisma.service.js';

export type PostMessageInput = Omit<ChatMessage, 'createdAt'>;

export const GENERAL_CHANNEL = 'restaurant-general';
const ORDER_CHANNEL_PREFIX = 'order-';

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eventLog: EventLogService,
  ) {}

  /**
   * Seuls deux types de canaux existent : le canal général et un canal par
   * commande existante (`order-<id>`). Tout autre identifiant est refusé,
   * pour qu'on ne puisse ni lire ni écrire dans un canal arbitraire.
   */
  async channelExists(channelId: string): Promise<boolean> {
    if (channelId === GENERAL_CHANNEL) {
      return true;
    }
    if (!channelId.startsWith(ORDER_CHANNEL_PREFIX)) {
      return false;
    }
    const orderId = channelId.slice(ORDER_CHANNEL_PREFIX.length);
    return (await this.prisma.order.count({where: {id: orderId}})) > 0;
  }

  listByChannel(channelId: string) {
    return this.prisma.chatMessage.findMany({
      where: {channelId},
      orderBy: {createdAt: 'asc'},
    });
  }

  async postMessage(input: PostMessageInput) {
    const message = await this.prisma.chatMessage.create({
      data: {
        channelId: input.channelId,
        authorId: input.authorId,
        content: input.content,
      },
    });

    await this.eventLog.publish('chat_message_created', {
      messageId: message.id,
      channelId: message.channelId,
      authorId: message.authorId,
      content: message.content,
    });

    return message;
  }
}
