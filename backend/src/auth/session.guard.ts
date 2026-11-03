import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import type {AuthenticatedUser} from './auth.service.js';
import {SessionService} from './session.service.js';

const IS_PUBLIC = 'isPublic';

/** Route accessible sans session (seulement login / logout). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Utilisateur authentifié par `SessionGuard` pour la requête en cours. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser =>
    context.switchToHttp().getRequest().user,
);

/**
 * Guard global : toute route REST (dont le long polling et le flux SSE)
 * exige une session valide, sauf celles marquées `@Public()`. Les gateways
 * WebSocket / Socket.IO s'authentifient de leur côté, à la connexion.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      return true;
    }

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = await this.sessions.authenticate(request.headers.cookie);
    if (!user) {
      throw new UnauthorizedException('Session absente ou expirée');
    }

    request.user = user;
    return true;
  }
}
