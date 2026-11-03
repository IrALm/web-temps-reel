import {Injectable} from '@nestjs/common';
import {HttpAdapterHost} from '@nestjs/core';
import type {WebSocketServer} from 'ws';
import {SessionService} from '../auth/session.service.js';

/**
 * Node n'autorise qu'un seul jeu de gestionnaux `upgrade` "propre" par
 * serveur HTTP : brancher plusieurs `new WebSocketServer({server, path})`
 * indépendamment sur le même serveur (un pour `/ws/chat`, un pour
 * `/ws/orders`) corrompt les deux connexions (chacun répond à l'upgrade
 * HTTP, quel que soit le chemin). Ce routeur centralise donc l'unique
 * écouteur `upgrade` du serveur HTTP et redistribue vers le bon
 * `WebSocketServer` (créé avec `{noServer: true}`) selon le chemin de la
 * requête — chaque gateway (`ChatWsGateway`, `OrderWsGateway`) s'enregistre
 * ici au lieu d'attacher son propre écouteur.
 *
 * C'est aussi le point d'authentification du WebSocket natif : le cookie de
 * session est vérifié avant d'accepter l'upgrade (401 sinon), et
 * l'utilisateur résolu est passé en 3ᵉ argument de l'événement
 * `connection`.
 *
 * Les chemins Socket.IO (`/socket.io/`) ne sont pas gérés ici : Socket.IO
 * attache son propre écouteur et ce routeur doit les laisser passer.
 */
@Injectable()
export class WsUpgradeRouter {
  private readonly servers = new Map<string, WebSocketServer>();
  private attached = false;

  constructor(
    private readonly httpAdapterHost: HttpAdapterHost,
    private readonly sessions: SessionService,
  ) {}

  register(path: string, wss: WebSocketServer) {
    this.servers.set(path, wss);
    this.attachOnce();
  }

  private attachOnce() {
    if (this.attached) {
      return;
    }
    const httpServer = this.httpAdapterHost.httpAdapter.getHttpServer();
    this.attached = true;

    httpServer.on('upgrade', async (request: any, socket: any, head: Buffer) => {
      const pathname = new URL(request.url ?? '', 'http://localhost').pathname;
      if (pathname.startsWith('/socket.io/')) {
        return;
      }

      const wss = this.servers.get(pathname);
      if (!wss) {
        socket.destroy();
        return;
      }

      const user = await this.sessions.authenticate(request.headers.cookie);
      if (!user) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request, user);
      });
    });
  }
}
