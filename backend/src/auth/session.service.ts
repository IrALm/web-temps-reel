import {createHash, randomBytes} from 'node:crypto';
import {Injectable, Logger} from '@nestjs/common';
import {JwtService} from '@nestjs/jwt';
import {PrismaService} from '../prisma/prisma.service.js';
import type {AuthenticatedUser} from './auth.service.js';

export const ACCESS_COOKIE = 'resto_session';
export const REFRESH_COOKIE = 'resto_refresh';
/** Durée de vie du token d'accès (JWT) — courte : il n'est jamais révoqué individuellement. */
export const ACCESS_TTL_SECONDS = 15 * 60;
/** Durée de vie d'un refresh token — renouvelée à chaque rotation. */
export const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;
/** Chemin du cookie de refresh : il n'est envoyé qu'aux routes /api/auth/*. */
const REFRESH_COOKIE_PATH = '/api/auth';
/**
 * Fenêtre pendant laquelle un refresh token déjà utilisé est encore toléré :
 * deux onglets qui rafraîchissent en même temps envoient le même token. Au-delà,
 * une réutilisation est traitée comme un vol et la session est révoquée.
 */
const REUSE_GRACE_MS = 10_000;

type AccessPayload = {sub: string; sid: string};

export type IssuedTokens = {accessToken: string; refreshToken: string | null};

export type RefreshResult =
  | {ok: true; user: AuthenticatedUser; tokens: IssuedTokens}
  | {ok: false; reason: 'missing' | 'invalid' | 'expired' | 'revoked' | 'reused'};

/**
 * Sessions à deux tokens, tous deux transportés en cookies `httpOnly` :
 *
 * - **token d'accès** : JWT signé (HS256), 15 min, contient l'utilisateur
 *   (`sub`) et la session (`sid`). Envoyé par le navigateur sur toutes les
 *   requêtes de la même origine — REST, SSE, WebSocket natif, Socket.IO.
 * - **refresh token** : valeur aléatoire opaque, 7 jours, stockée en base sous
 *   forme de hash. À usage unique : chaque `POST /api/auth/refresh` le
 *   consomme et en émet un nouveau (rotation).
 *
 * Chaque vérification d'un token d'accès relit la session et l'utilisateur en
 * base : une déconnexion, ou un changement de rôle, s'applique immédiatement.
 */
@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);

  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  /** Ouvre une nouvelle session après un login réussi. */
  async open(user: AuthenticatedUser): Promise<IssuedTokens> {
    const session = await this.prisma.session.create({data: {userId: user.id}});
    return {
      accessToken: await this.signAccess(user.id, session.id),
      refreshToken: await this.createRefreshToken(session.id),
    };
  }

  /** Utilisateur porté par le cookie d'accès, ou `null` si absent, invalide, expiré ou session révoquée. */
  async authenticate(cookieHeader: string | undefined): Promise<AuthenticatedUser | null> {
    const token = readCookie(cookieHeader, ACCESS_COOKIE);
    if (!token) {
      return null;
    }

    let payload: AccessPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessPayload>(token);
    } catch {
      return null;
    }

    const session = await this.prisma.session.findUnique({
      where: {id: payload.sid},
      include: {user: {select: {id: true, name: true, role: true}}},
    });
    if (!session || session.revokedAt || session.userId !== payload.sub) {
      return null;
    }
    return session.user;
  }

  /**
   * Consomme le refresh token et émet une nouvelle paire (rotation).
   * Un token déjà consommé, présenté hors de la fenêtre de tolérance, révoque
   * toute la session : c'est le signe qu'il a été copié.
   */
  async refresh(cookieHeader: string | undefined): Promise<RefreshResult> {
    const raw = readCookie(cookieHeader, REFRESH_COOKIE);
    if (!raw) {
      return {ok: false, reason: 'missing'};
    }

    const stored = await this.prisma.refreshToken.findUnique({
      where: {tokenHash: hashToken(raw)},
      include: {session: {include: {user: {select: {id: true, name: true, role: true}}}}},
    });
    if (!stored) {
      return {ok: false, reason: 'invalid'};
    }
    const {session} = stored;
    if (session.revokedAt) {
      return {ok: false, reason: 'revoked'};
    }
    if (stored.expiresAt.getTime() < Date.now()) {
      return {ok: false, reason: 'expired'};
    }

    if (stored.usedAt) {
      if (Date.now() - stored.usedAt.getTime() <= REUSE_GRACE_MS) {
        // Rafraîchissement concurrent (autre onglet) : nouveau token d'accès,
        // le refresh token a déjà été remplacé par la première requête.
        return {
          ok: true,
          user: session.user,
          tokens: {accessToken: await this.signAccess(session.userId, session.id), refreshToken: null},
        };
      }
      await this.revoke(session.id);
      this.logger.warn(`Refresh token réutilisé : session ${session.id} révoquée`);
      return {ok: false, reason: 'reused'};
    }

    // Marquage atomique : si deux requêtes arrivent au même instant, une seule
    // effectue la rotation ; l'autre retombe dans le cas « déjà utilisé ».
    const claimed = await this.prisma.refreshToken.updateMany({
      where: {id: stored.id, usedAt: null},
      data: {usedAt: new Date()},
    });
    if (claimed.count === 0) {
      return this.refresh(cookieHeader);
    }

    // Les anciens tokens consommés de cette session ne servent plus à rien.
    await this.prisma.refreshToken.deleteMany({
      where: {sessionId: session.id, usedAt: {lt: new Date(Date.now() - REUSE_GRACE_MS)}},
    });

    return {
      ok: true,
      user: session.user,
      tokens: {
        accessToken: await this.signAccess(session.userId, session.id),
        refreshToken: await this.createRefreshToken(session.id),
      },
    };
  }

  /** Déconnexion : révoque la session désignée par le refresh token ou, à défaut, par le token d'accès. */
  async close(cookieHeader: string | undefined): Promise<void> {
    const raw = readCookie(cookieHeader, REFRESH_COOKIE);
    if (raw) {
      const stored = await this.prisma.refreshToken.findUnique({where: {tokenHash: hashToken(raw)}});
      if (stored) {
        await this.revoke(stored.sessionId);
        return;
      }
    }

    const access = readCookie(cookieHeader, ACCESS_COOKIE);
    if (access) {
      try {
        const payload = await this.jwt.verifyAsync<AccessPayload>(access);
        await this.revoke(payload.sid);
      } catch {
        // Token expiré ou invalide : rien à révoquer.
      }
    }
  }

  /** En-têtes `Set-Cookie` pour une paire de tokens (`null` = cookie inchangé). */
  cookies(tokens: IssuedTokens, secure: boolean): string[] {
    const cookies = [buildCookie(ACCESS_COOKIE, tokens.accessToken, '/', ACCESS_TTL_SECONDS, secure)];
    if (tokens.refreshToken) {
      cookies.push(
        buildCookie(REFRESH_COOKIE, tokens.refreshToken, REFRESH_COOKIE_PATH, REFRESH_TTL_SECONDS, secure),
      );
    }
    return cookies;
  }

  /** En-têtes `Set-Cookie` qui suppriment les deux cookies. */
  clearCookies(secure: boolean): string[] {
    return [
      buildCookie(ACCESS_COOKIE, '', '/', 0, secure),
      buildCookie(REFRESH_COOKIE, '', REFRESH_COOKIE_PATH, 0, secure),
    ];
  }

  private signAccess(userId: string, sessionId: string): Promise<string> {
    return this.jwt.signAsync({sub: userId, sid: sessionId} satisfies AccessPayload);
  }

  private async createRefreshToken(sessionId: string): Promise<string> {
    const raw = randomBytes(48).toString('base64url');
    await this.prisma.refreshToken.create({
      data: {
        sessionId,
        tokenHash: hashToken(raw),
        expiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000),
      },
    });
    return raw;
  }

  private async revoke(sessionId: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: {id: sessionId, revokedAt: null},
      data: {revokedAt: new Date()},
    });
    await this.prisma.refreshToken.deleteMany({where: {sessionId}});
  }
}

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

function buildCookie(name: string, value: string, path: string, maxAge: number, secure: boolean): string {
  const parts = [`${name}=${value}`, `Path=${path}`, 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAge}`];
  if (secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) {
    return null;
  }
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === name) {
      return decodeURIComponent(part.slice(index + 1).trim()) || null;
    }
  }
  return null;
}
