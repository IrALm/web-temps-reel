import type { NestExpressApplication } from '@nestjs/platform-express';

/**
 * Réglages de l'application partagés entre `main.ts` et les tests
 * d'intégration : les tests montent ainsi exactement la même API (mêmes
 * chemins, même lecture des en-têtes du proxy) que la production.
 */
export function configureApp(app: NestExpressApplication): NestExpressApplication {
  // Pas de CORS : le frontend et l'API sont servis sur la même origine par
  // le reverse proxy nginx · aucune autre origine n'a à appeler l'API.
  //
  // Le backend n'est joint qu'à travers le proxy (réseau Docker privé) :
  // on fait confiance à ses en-têtes X-Forwarded-* pour connaître la vraie
  // IP du client (limitation des tentatives de login) et le protocole
  // (cookie `Secure` en HTTPS).
  app.set('trust proxy', 'loopback, uniquelocal');
  app.disable('x-powered-by');
  // Toutes les routes REST (dont le SSE, qui est une route @Controller
  // normale côté Nest) passent sous /api · nécessaire pour les distinguer
  // des routes Angular sur la même origine derrière le reverse proxy
  // (ex. /orders = route Angular, /api/orders = endpoint REST).
  // Ne concerne pas /ws/* (WsUpgradeRouter) ni /socket.io/ (Socket.IO),
  // gérés en dehors du routeur HTTP de Nest.
  app.setGlobalPrefix('api');
  return app;
}
