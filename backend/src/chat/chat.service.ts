import {Injectable} from '@nestjs/common';
import type {ChatMessage} from '@resto/shared';
import {EventLogService} from '../events/event-log.service.js';
import {PrismaService} from '../prisma/prisma.service.js';

export type PostMessageInput = Omit<ChatMessage, 'createdAt'>;

/** Résumé d'un canal pour la liste des conversations. */
export interface ChannelSummary {
  channelId: string;
  unread: number;
  lastMessage: {authorId: string; content: string; createdAt: Date} | null;
}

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

  /**
   * Dernier message et nombre de non-lus de chaque canal qui a des messages.
   * Non lu = écrit par quelqu'un d'autre après la dernière lecture de l'utilisateur.
   */
  async summary(userId: string): Promise<ChannelSummary[]> {
    const [lasts, unread] = await Promise.all([
      this.prisma.$queryRaw<{channelId: string; authorId: string; content: string; createdAt: Date}[]>`
        SELECT DISTINCT ON ("channelId") "channelId", "authorId", "content", "createdAt"
        FROM "ChatMessage"
        ORDER BY "channelId", "createdAt" DESC`,
      this.prisma.$queryRaw<{channelId: string; count: bigint}[]>`
        SELECT m."channelId", COUNT(*) AS count
        FROM "ChatMessage" m
        LEFT JOIN "ChatRead" r ON r."channelId" = m."channelId" AND r."userId" = ${userId}
        WHERE m."authorId" <> ${userId}
          AND (r."lastReadAt" IS NULL OR m."createdAt" > r."lastReadAt")
        GROUP BY m."channelId"`,
    ]);
    const counts = new Map(unread.map((u) => [u.channelId, Number(u.count)]));
    return lasts.map((l) => ({
      channelId: l.channelId,
      unread: counts.get(l.channelId) ?? 0,
      lastMessage: {authorId: l.authorId, content: l.content, createdAt: l.createdAt},
    }));
  }

  /** Marque le canal comme lu jusqu'à maintenant. */
  async markRead(userId: string, channelId: string): Promise<void> {
    const lastReadAt = new Date();
    await this.prisma.chatRead.upsert({
      where: {userId_channelId: {userId, channelId}},
      create: {userId, channelId, lastReadAt},
      update: {lastReadAt},
    });
  }
}
