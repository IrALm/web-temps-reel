import {Controller, Get, NotFoundException, Param} from '@nestjs/common';
import {ChatService} from './chat.service.js';

@Controller('chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  /** Historique d'un canal, chargé une fois à l'ouverture (le WS ne pousse que les nouveaux messages). */
  @Get(':channelId/messages')
  async listMessages(@Param('channelId') channelId: string) {
    if (!(await this.chatService.channelExists(channelId))) {
      throw new NotFoundException('Canal inconnu');
    }
    return this.chatService.listByChannel(channelId);
  }
}
