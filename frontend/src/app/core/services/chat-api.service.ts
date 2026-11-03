import {HttpClient} from '@angular/common/http';
import {Injectable, inject} from '@angular/core';
import {firstValueFrom} from 'rxjs';
import type {ChatMessage} from '@resto/shared';
import {API_BASE_URL} from '../config';

export type ChatMessageWithId = ChatMessage & {id: string};

/** Dernier message et non-lus d'un canal (GET /chat/summary). */
export interface ChannelSummary {
  channelId: string;
  unread: number;
  lastMessage: {authorId: string; content: string; createdAt: Date} | null;
}

@Injectable({providedIn: 'root'})
export class ChatApiService {
  private readonly http = inject(HttpClient);

  history(channelId: string): Promise<ChatMessageWithId[]> {
    return firstValueFrom(
      this.http.get<ChatMessageWithId[]>(`${API_BASE_URL}/chat/${channelId}/messages`),
    );
  }

  async summary(): Promise<ChannelSummary[]> {
    const list = await firstValueFrom(this.http.get<ChannelSummary[]>(`${API_BASE_URL}/chat/summary`));
    return list.map((s) => ({
      ...s,
      lastMessage: s.lastMessage ? {...s.lastMessage, createdAt: new Date(s.lastMessage.createdAt)} : null,
    }));
  }

  markRead(channelId: string): Promise<unknown> {
    return firstValueFrom(this.http.post(`${API_BASE_URL}/chat/${channelId}/read`, {}));
  }
}
