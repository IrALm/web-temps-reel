import {Controller, Get, HttpCode, NotFoundException, Param, Post} from '@nestjs/common';
import type {AuthenticatedUser} from '../auth/auth.service.js';
import {CurrentUser} from '../auth/session.guard.js';
import {ChatService} from './chat.service.js';

@Controller('chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  /** Liste des conversations : dernier message et non-lus de l'utilisateur connecté. */
  @Get('summary')
  summary(@CurrentUser() user: AuthenticatedUser) {
    return this.chatService.summary(user.id);
  }

  /** Historique d'un canal, chargé une fois à l'ouverture (le WS ne pousse que les nouveaux messages). */
  @Get(':channelId/messages')
  async listMessages(@Param('channelId') channelId: string) {
    if (!(await this.chatService.channelExists(channelId))) {
      throw new NotFoundException('Canal inconnu');
    }
    return this.chatService.listByChannel(channelId);
  }

  /** L'utilisateur a lu le canal jusqu'à maintenant. */
  @Post(':channelId/read')
  @HttpCode(204)
  async markRead(@Param('channelId') channelId: string, @CurrentUser() user: AuthenticatedUser) {
    if (!(await this.chatService.channelExists(channelId))) {
      throw new NotFoundException('Canal inconnu');
    }
    await this.chatService.markRead(user.id, channelId);
  }
}
