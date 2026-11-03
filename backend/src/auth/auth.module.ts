import {randomBytes} from 'node:crypto';
import {Logger, Module} from '@nestjs/common';
import {APP_GUARD} from '@nestjs/core';
import {JwtModule} from '@nestjs/jwt';
import {AuthController} from './auth.controller.js';
import {AuthService} from './auth.service.js';
import {SessionGuard} from './session.guard.js';
import {ACCESS_TTL_SECONDS, SessionService} from './session.service.js';
import {UsersController} from './users.controller.js';

/**
 * Sans `JWT_SECRET`, un secret aléatoire est généré au démarrage : jamais de
 * secret connu dans le dépôt. Les tokens d'accès en cours deviennent invalides
 * à chaque redémarrage du backend, mais les refresh tokens (stockés en base)
 * restent valables : le frontend en obtient de nouveaux sans reconnexion.
 * En production, fournir `JWT_SECRET` (voir .env.example).
 */
function resolveJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret) {
    return secret;
  }
  new Logger('AuthModule').warn(
    "JWT_SECRET non défini : secret aléatoire généré, les tokens d'accès seront renouvelés après chaque redémarrage",
  );
  return randomBytes(48).toString('base64url');
}

@Module({
  imports: [
    JwtModule.register({
      secret: resolveJwtSecret(),
      signOptions: {expiresIn: ACCESS_TTL_SECONDS, algorithm: 'HS256'},
      verifyOptions: {algorithms: ['HS256']},
    }),
  ],
  controllers: [AuthController, UsersController],
  providers: [AuthService, SessionService, {provide: APP_GUARD, useClass: SessionGuard}],
  exports: [AuthService, SessionService],
})
export class AuthModule {}
