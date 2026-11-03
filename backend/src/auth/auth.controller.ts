import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {Throttle, ThrottlerGuard} from '@nestjs/throttler';
import type {Request, Response} from 'express';
import {loginSchema, type Login} from '@resto/shared';
import {ZodValidationPipe} from '../common/zod-validation.pipe.js';
import {AuthService, type AuthenticatedUser} from './auth.service.js';
import {CurrentUser, Public} from './session.guard.js';
import {SessionService} from './session.service.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly sessions: SessionService,
  ) {}

  /**
   * Vérifie les identifiants, ouvre une session et pose les deux cookies
   * (accès + refresh). Limité à 5 tentatives par minute et par adresse IP
   * contre le brute force.
   */
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({default: {limit: 5, ttl: 60_000}})
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: Login,
    @Req() request: Request,
    @Res({passthrough: true}) response: Response,
  ) {
    const user = await this.authService.validateCredentials(body.name, body.password);
    const tokens = await this.sessions.open(user);
    response.setHeader('Set-Cookie', this.sessions.cookies(tokens, request.secure));
    return user;
  }

  /**
   * Échange le refresh token (cookie limité à /api/auth) contre un nouveau
   * token d'accès et un nouveau refresh token. En cas d'échec, les cookies
   * sont supprimés et le client doit se reconnecter.
   */
  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() request: Request, @Res({passthrough: true}) response: Response) {
    const result = await this.sessions.refresh(request.headers.cookie);
    if (!result.ok) {
      response.setHeader('Set-Cookie', this.sessions.clearCookies(request.secure));
      throw new UnauthorizedException('Session expirée, reconnectez-vous');
    }
    response.setHeader('Set-Cookie', this.sessions.cookies(result.tokens, request.secure));
    return result.user;
  }

  /** Révoque la session côté serveur puis supprime les cookies. */
  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() request: Request, @Res({passthrough: true}) response: Response) {
    await this.sessions.close(request.headers.cookie);
    response.setHeader('Set-Cookie', this.sessions.clearCookies(request.secure));
  }

  /** Utilisateur de la session courante — permet au frontend de vérifier qu'elle est toujours valide. */
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser) {
    return user;
  }
}
