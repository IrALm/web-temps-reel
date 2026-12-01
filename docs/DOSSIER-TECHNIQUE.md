# KitchUp : dossier technique

**Présenté par : Moise AGANZE LWABOSHI**

---

**KitchUp** (« la cuisine connectée », anciennement RestoCommande) relie en temps réel le téléphone du serveur, l'écran de la cuisine et le plan de salle 3D d'un restaurant, avec une messagerie d'équipe. Les mises à jour des commandes peuvent être reçues par 5 mécanismes différents (Polling, Long polling, SSE, WebSocket natif, Socket.IO), sélectionnables en direct depuis l'interface.

**Version 2 (novembre 2026)** : nouvelle identité visuelle et design system accessible (clair / sombre), écran cuisine en 4 colonnes par poste, étape « Prête au passe » avec alertes au serveur, salle 3D sur plusieurs niveaux, restaurant configurable (nom, logo, postes, délais), messagerie façon WhatsApp avec messages non lus, page d'accueil publique et application installable (PWA) sur ordinateur, Android et iPhone. Voir [§13](#13-interface-et-design-system) à [§16](#16-axes-damélioration-et-dévolution).

## Sommaire

1. [Besoin client et exigences](#1-besoin-client-et-exigences)
2. [Fonctionnalités et rôles](#2-fonctionnalités-et-rôles)
3. [Architecture](#3-architecture)
4. [Modèle de données](#4-modèle-de-données)
5. [Cycle de vie d'une commande](#5-cycle-de-vie-dune-commande)
6. [Les 5 mécanismes temps réel](#6-les-5-mécanismes-temps-réel)
7. [Chat](#7-chat)
8. [Salles Socket.IO et autorisations](#8-salles-socketio-et-autorisations)
9. [Événements, commandes et endpoints](#9-événements-commandes-et-endpoints)
10. [Sécurité](#10-sécurité)
11. [Déploiement Docker](#11-déploiement-docker)
12. [Jumeau numérique de la salle (3D)](#12-jumeau-numérique-de-la-salle-3d)
13. [Interface et design system](#13-interface-et-design-system)
14. [Restaurant configurable](#14-restaurant-configurable)
15. [Page d'accueil, identité de marque et PWA](#15-page-daccueil-identité-de-marque-et-pwa)
16. [Axes d'amélioration et d'évolution](#16-axes-damélioration-et-dévolution)

---

## 1. Besoin client et exigences

### 1.1 Besoin client

Un restaurant a besoin d'un tableau de commandes partagé entre trois postes, qui ne travaillent ni au même endroit ni au même rythme :

- **le serveur**, en salle, prend les commandes ;
- **la cuisine** doit voir apparaître chaque nouvelle commande sans rafraîchir la page ;
- **le responsable** supervise tout le service et peut intervenir, par exemple pour annuler une commande.

Les trois postes doivent voir les mêmes commandes évoluer **en temps réel**, sans recharger la page. Ils doivent aussi pouvoir échanger des messages courts (allergie signalée, retard en cuisine…) dans un chat d'équipe.

Le besoin est aussi **pédagogique** : comparer concrètement, dans une même application, plusieurs façons d'obtenir ce temps réel, avec leurs coûts et leurs limites.

### 1.2 Exigences fonctionnelles

- Créer, lister, faire évoluer et annuler une commande, en contrôlant les transitions de statut et les droits de chaque rôle.
- Recevoir les nouvelles commandes et les changements de statut sans recharger la page.
- Disposer d'un chat général et d'un fil par commande, avec l'historique des messages.
- Choisir en direct le mécanisme qui reçoit les mises à jour : Polling, Long polling, SSE, WebSocket natif ou Socket.IO.
- Observer en direct les requêtes et les événements de chaque mécanisme dans un panneau de performance.
- Visualiser la salle en 3D et gérer l'occupation des tables (installer, ajuster, réserver, libérer), synchronisé entre tous les utilisateurs.
- *(v2)* Prévenir le serveur quand un plat est prêt au passe, et lui laisser confirmer le service depuis son téléphone.
- *(v2)* Organiser la cuisine par poste (chaud, froid, pâtisserie, bar), avec des seuils de retard propres à chaque poste.
- *(v2)* Gérer un restaurant sur plusieurs niveaux et zones, et le configurer à son image (nom, logo, postes, délais).
- *(v2)* Suivre les messages non lus de chaque conversation.
- *(v2)* Installer l'application sur ordinateur, Android et iPhone.

### 1.3 Exigences de la version 2 (interface)

- **Accessibilité** visée WCAG 2.1 AA : contrastes vérifiés (texte ≥ 4,5:1, éléments d'interface ≥ 3:1), cibles tactiles ≥ 44 px, navigation au clavier, focus visible, `aria-live` pour les changements, respect de `prefers-reduced-motion`.
- **Ton professionnel** : palette sobre (ardoise et bleu), couleurs réservées aux états, aucune couleur « enfantine ».
- **Tous les écrans** : téléphone (vraie allure d'application mobile, barre d'onglets), tablette, ordinateur, écran mural de cuisine et plein écran de salle.

### 1.4 Exigences non fonctionnelles

- Le serveur fait **autorité** sur les données : un client ne modifie jamais directement l'état partagé. Il demande une transition, que le serveur valide.
- L'identité d'un utilisateur ne vient jamais du contenu d'un message envoyé par le client : le serveur la résout toujours lui-même.
- Le client traite les événements de façon idempotente : recevoir deux fois le même événement n'a pas d'effet.
- Une modification concurrente est détectée et refusée, au lieu d'écraser silencieusement celle d'un autre client.
- Après une coupure réseau, les événements manqués sont rattrapés, pour les mécanismes qui le permettent.

## 2. Fonctionnalités et rôles

| Rôle | Compte de démo | Écran ([orders-board.component.html](../frontend/src/app/features/orders/orders-board.component.html)) |
|---|---|---|
| `waiter` | Bob Waiter, Inès Waiter | Écran mobile : carte avec photos et bouton **« Précision »** dédié (sans oignon, bien cuit…), total en direct ; suivi en trois sections **« À servir »** (prêtes au passe), **« En cuisine »** et **« Servies à l'instant »**. Bouton **« Marquer servie »** avec **annulation pendant 30 s**. Alerte « plat prêt » au choix **bip** (défaut), **voix** ou muet, avec **vibration** sur Android |
| `cook` | Chloe Cook | Écran mural sombre en **4 colonnes** : À préparer · En préparation · **Prête au passe** · Servies. Filtre **par poste** (chaud, froid, pâtisserie, bar) : un ticket multi-poste n'affiche que les lignes du poste, avec « + n lignes sur un autre poste ». Chronos avec **seuils de retard par poste**, la plus ancienne en premier, **annonce vocale** des nouvelles commandes |
| `manager` | Alice Manager | Vue d'ensemble de toutes les commandes, toutes les actions (préparer, prête, servie, **annuler en deux clics**), et la page **Réglages** ([§14](#14-restaurant-configurable)) |

Le mot de passe des comptes est `password123`. Les comptes et le menu sont créés par [seed.js](../backend/prisma/seed.js).

Fonctionnalités communes à tous les rôles :
- **sélecteur de mode** ([mode-selector.component.ts](../frontend/src/app/shared/mode-selector/mode-selector.component.ts)) pour choisir le mécanisme qui reçoit les mises à jour (WebSocket natif par défaut) ;
- **panneau de performance** ([performance-panel.component.ts](../frontend/src/app/shared/performance-panel/performance-panel.component.ts)), qui liste chaque requête, événement ou changement d'état de connexion, avec sa latence ;
- **carrousel de photos** des plats sur chaque commande ([order-photo-carousel.component.ts](../frontend/src/app/shared/order-photo-carousel/order-photo-carousel.component.ts)) ;
- **chat d'équipe** (page `/chat`), voir [§7](#7-chat) ;
- **salle en 3D** (page `/salle`) : jumeau numérique des tables, de leur occupation et des commandes, avec les actions de service en salle, voir [§12](#12-jumeau-numérique-de-la-salle-3d) ;
- **messages d'action** ([http-error.ts](../frontend/src/app/shared/http-error.ts)) : bandeau vert (succès) ou rouge (erreur), fermable et qui disparaît seul après 6 s. Les erreurs du serveur sont traduites en phrases claires : champ et limite pour une validation (« Numéro de table : 999 maximum. »), numéro de table et statut pour un conflit, sans jamais d'identifiant technique. Les cas simples (table manquante, aucun plat) sont vérifiés avant l'envoi ;
- le **mode choisi est mémorisé** dans le navigateur et retrouvé au rechargement ;
- l'heure des commandes est affichée seule pour le jour même, avec la date sinon.

Routes : `/` page d'accueil publique ([§15](#15-page-daccueil-identité-de-marque-et-pwa)), `/login`, puis `/orders`, `/salle`, `/chat` et `/reglages` (responsable). Les routes de l'application sont protégées par [auth.guard.ts](../frontend/src/app/core/guards/auth.guard.ts) : sans session valide (vérifiée auprès du serveur), l'utilisateur est redirigé vers `/login`. Toute l'API exige une session, voir [§10](#10-sécurité).

## 3. Architecture

Le projet est un monorepo npm (workspaces) :

| Dossier | Contenu |
|---|---|
| [backend/](../backend) | API NestJS 12, Prisma, `ws`, Socket.IO |
| [frontend/](../frontend) | Angular 21 (signals, composants standalone) |
| [shared/](../shared/src) | Schémas Zod et types utilisés par le backend et le frontend |
| [proxy/](../proxy) | Reverse proxy nginx |

Principe : **un seul point d'écriture des événements, plusieurs transports qui l'écoutent.**

```mermaid
flowchart LR
    subgraph Client["Client Angular"]
        UI["OrdersBoardComponent /\nChatComponent"]
        Api["OrdersApiService\n(mutations REST)"]
        Strat["RealtimeOrdersService\n(5 stratégies de réception)"]
        Mon["NetworkMonitorService"]
        UI --> Api
        UI --> Strat
        Strat --> Mon
    end

    subgraph Server["Serveur NestJS"]
        RestCtrl["OrdersController"]
        Svc["OrderService / ChatService"]
        Log["EventLogService"]
        Emitter(["EventEmitter2"])
        DB[("PostgreSQL\ntable Event")]

        RestCtrl --> Svc
        Svc --> Log
        Log --> DB
        Log --> Emitter
        Emitter --> LP["OrderUpdatesService"]
        Emitter --> Sse["OrderSseService"]
        Emitter --> Ws["OrderWsGateway"]
        Emitter --> SioGw["RealtimeGateway"]
    end

    Api -- "POST / PATCH" --> RestCtrl
    Strat -- "GET /api/orders" --> RestCtrl
    LP -. "réponse" .-> Strat
    Sse -. "push" .-> Strat
    Ws -. "push" .-> Strat
    SioGw -. "push" .-> Strat
```

- [event-log.service.ts](../backend/src/events/event-log.service.ts) — `EventLogService.publish()` est appelé par `OrderService` et `ChatService` après chaque écriture métier. Il insère une ligne dans la table `Event` (son `id` auto-incrémenté sert de curseur de rattrapage), puis émet la même enveloppe `{...payload, eventId, createdAt}` sur `EventEmitter2`.
- Les transports (`OrderUpdatesService`, `OrderSseService`, `OrderWsGateway`, `ChatWsGateway`, `RealtimeGateway`) ne contiennent aucune logique métier : ils lisent la table `Event` pour le rattrapage et écoutent `EventEmitter2` pour le direct.
- Côté frontend, les **mutations passent toujours par REST** ([orders-api.service.ts](../frontend/src/app/core/services/orders-api.service.ts)), quel que soit le mode choisi. Seule la réception change.

## 4. Modèle de données

Défini dans [schema.prisma](../backend/prisma/schema.prisma) :

| Modèle | Champs principaux |
|---|---|
| `User` | `name`, `password` (hash bcrypt), `role` (`manager` / `waiter` / `cook`) |
| `MenuItem` | `name`, `price`, `category`, `imageUrl`, `stationId` *(v2, poste de cuisine)* |
| `Order` | `tableNumber`, `waiterId`, `status` (`pending` / `in_preparation` / `ready` *(v2)* / `served` / `cancelled`), `createdAt`, `updatedAt` |
| `OrderItem` | `orderId`, `menuItemId`, `quantity`, `constraints[]` |
| `ChatMessage` | `channelId`, `authorId`, `content` (index `channelId, createdAt`) |
| `ChatRead` *(v2)* | `userId`, `channelId`, `lastReadAt` — dernière lecture d'un canal, pour les non-lus ([§7](#7-chat)) |
| `RestaurantSettings` *(v2)* | ligne unique `id = 1` : `name`, `logoUrl`, `salleAnnounceDelaySec` |
| `KitchenStation` *(v2)* | `id` (`chaud`, `froid`…), `name`, `position`, `warnMinutes`, `lateMinutes` |
| `FloorLevel` *(v2)* | `id`, `name`, `position`, `style` (`ground` / `indoor` / `rooftop`) |
| `FloorZone` *(v2)* | `key` (= `RestaurantTable.zone`), `name`, `levelId` |
| `Event` | `id` (autoincrement), `type`, `payload` (JSON), `createdAt` |
| `Session` | `userId`, `createdAt`, `revokedAt` — une connexion (voir [§10.1](#101-authentification--token-daccès--refresh-token)) |
| `RefreshToken` | `sessionId`, `tokenHash` (SHA-256), `expiresAt`, `usedAt` |
| `RestaurantTable` | `number` (clé), `capacity`, `zone`, `x`, `z`, `rotation`, `shape`, `status` (`free` / `occupied` / `reserved`), `guests`, `groupName`, `occupiedSince`, `reservationName`, `reservationTime`, `reservationGuests` — voir [§12](#12-jumeau-numérique-de-la-salle-3d) |

Les photos du menu sont des fichiers locaux servis depuis [frontend/public/menu/](../frontend/public/menu), sauf celle de la Salade César, qui est une URL externe. Les plats ajoutés en v2 n'ont pas encore de photo.

Les migrations v2 sont [20261103210000_service_flow_floors_settings](../backend/prisma/migrations/20261103210000_service_flow_floors_settings/migration.sql) et [20261103230000_chat_reads](../backend/prisma/migrations/20261103230000_chat_reads/migration.sql).

## 5. Cycle de vie d'une commande

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> in_preparation : cook ou manager
    pending --> cancelled : manager
    in_preparation --> ready : cook ou manager
    in_preparation --> cancelled : manager
    ready --> served : waiter ou manager
    ready --> cancelled : manager
    served --> ready : waiter, annulation sous 30 s
    served --> [*]
    cancelled --> [*]
```

[order.service.ts](../backend/src/order/order.service.ts) — `updateStatus(orderId, expectedStatus, requestedStatus)` :

```ts
const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['in_preparation', 'cancelled'],
  in_preparation: ['ready', 'cancelled'],
  ready: ['served', 'cancelled'],
  served: ['ready'], // annulation du « servie »
  cancelled: [],
};
```

*(v2)* **« Prête au passe »** (`ready`) : la cuisine signale que le plat attend d'être servi ; le téléphone du serveur bipe (ou parle) et vibre. Le serveur confirme **« Servie »** depuis la table. Il peut **annuler** pendant 30 s à l'écran : le serveur accepte le retour `served → ready` jusqu'à 35 s (`UNDO_SERVED_MS`, marge réseau comprise), au-delà « Trop tard pour annuler ».

1. Commande introuvable → `404 Not Found`.
2. Statut réel ≠ `expectedStatus` (un autre client a modifié la commande entre-temps) → `409 Conflict`.
3. Transition absente de `ALLOWED_TRANSITIONS` → `422 Unprocessable Entity`.
4. Sinon, mise à jour puis publication de `order_status_updated` (`orderId`, `previousStatus`, `status`).

La création publie `order_created` (`orderId`, `tableNumber`, `waiterId`, `items`, `status`).

## 6. Les 5 mécanismes temps réel

Tout se trouve côté client dans [realtime-orders.service.ts](../frontend/src/app/core/services/realtime-orders.service.ts). `setMode()` ferme le mécanisme précédent (`AbortController`, fermeture de la socket), remet le curseur à 0, vide la liste et le panneau de performance, puis démarre la stratégie choisie.

Les événements reçus sont validés avec les schémas Zod de [order-events.schema.ts](../shared/src/events/order-events.schema.ts) puis appliqués par `applyEvent()` :
- `order:created` → `upsertOrder()` ajoute la commande, sauf si son `id` est déjà connu (un rejeu ne crée pas de doublon) ;
- `order:status-updated` → met à jour le statut de la commande concernée.

### 6.1 Polling

| Fichier | Rôle |
|---|---|
| [orders.controller.ts](../backend/src/order/orders.controller.ts) — `GET /api/orders` | Renvoie toutes les commandes avec leurs plats |
| `startPolling()` | Appel immédiat puis `setInterval` toutes les **4 s** ; remplace intégralement la liste |

```mermaid
sequenceDiagram
    participant C as Client
    participant S as OrdersController
    loop toutes les 4 s
        C->>S: GET /api/orders
        S-->>C: liste complète
        C->>C: remplace la liste
    end
```

**Avantages**
- Le plus simple à écrire et à déboguer : une requête HTTP classique.
- Aucun état de connexion à garder côté serveur ; compatible avec n'importe quel proxy ou cache.
- Résiste naturellement aux coupures : chaque appel repart de zéro.

**Inconvénients**
- Latence liée à l'intervalle : un changement peut mettre jusqu'à 4 s à apparaître.
- Beaucoup de requêtes inutiles quand rien ne change : la charge dépend du nombre de clients × la fréquence, pas de l'activité réelle.
- Réduire l'intervalle fait grimper la charge serveur : le compromis latence/coût est mauvais.

### 6.2 Long polling

| Fichier | Rôle |
|---|---|
| `GET /api/orders/updates?after=<eventId>` | Point d'entrée |
| [order-updates.service.ts](../backend/src/order/order-updates.service.ts) — `waitForUpdates()` | Renvoie immédiatement les événements `id > after` s'il y en a ; sinon attend le prochain événement sur `EventEmitter2`, ou répond `[]` au bout de **25 s** |
| `startLongPolling()` | Boucle `while` : rappelle aussitôt avec le curseur mis à jour ; attend 1 s après une erreur réseau |

```mermaid
sequenceDiagram
    participant C as Client
    participant U as OrderUpdatesService
    participant DB as Table Event
    participant Em as EventEmitter2

    C->>U: GET /api/orders/updates?after=42
    U->>DB: Event WHERE id > 42
    alt événements manqués
        U-->>C: [43, 44] (immédiat)
    else rien de nouveau
        U->>Em: écoute order_created / order_status_updated
        Em-->>U: événement (ou 25 s écoulées)
        U-->>C: [événement] (ou [])
    end
    C->>U: GET /api/orders/updates?after=<nouveau curseur>
```

**Avantages**
- Latence quasi nulle dès qu'un événement survient.
- Reste du HTTP classique : aucun protocole spécial, ni bibliothèque cliente ; passe les proxys et les pare-feux.
- Le curseur `after` rend la reprise après coupure simple et sans perte.

**Inconvénients**
- Une connexion HTTP reste ouverte par client pendant toute l'attente (jusqu'à 25 s), ce qui coûte cher à grande échelle.
- Unidirectionnel : toute action du client passe par une requête séparée.
- Chaque cycle réponse → nouvelle requête ajoute le coût d'une requête HTTP.

### 6.3 Server-Sent Events (SSE)

| Fichier | Rôle |
|---|---|
| `GET /api/orders/stream` (`@Sse`) | Curseur lu dans l'en-tête `Last-Event-ID`, sinon dans `?after=` |
| [order-sse.service.ts](../backend/src/order/order-sse.service.ts) — `streamSince()` | Observable RxJS : rattrapage depuis la table `Event`, puis flux en direct ; un `heartbeat` toutes les **20 s** |
| `startSse()` | `new EventSource(...)`, écoute les événements nommés `order:created` et `order:status-updated` |

Chaque message SSE porte un `id` égal à l'`eventId`. En cas de coupure, `EventSource` se reconnecte seul en renvoyant `Last-Event-ID`, et le serveur rejoue uniquement les événements manqués.

```mermaid
sequenceDiagram
    participant C as EventSource
    participant S as OrderSseService
    participant DB as Table Event
    participant Em as EventEmitter2

    C->>S: GET /api/orders/stream?after=0
    S->>DB: Event WHERE id > 0
    S-->>C: event: order:created / id: 43
    Em->>S: order_status_updated
    S-->>C: event: order:status-updated / id: 44
    Note over C: reconnexion auto avec Last-Event-ID: 44
```

Pour SSE, WebSocket et Socket.IO, le panneau de performance affiche une latence égale à `Date.now() − createdAt` de l'événement. Pour un événement rejoué au rattrapage, cette valeur correspond donc à son ancienneté, et non à un temps de transport.

**Avantages**
- Reconnexion et rattrapage **natifs au navigateur** (`EventSource` + `Last-Event-ID`), sans code applicatif dédié.
- Événements nommés et identifiants stables : le client sait ce qu'il reçoit et d'où reprendre.
- Reste du HTTP (une requête, une réponse en flux) : passe les proxys plus facilement qu'un WebSocket.

**Inconvénients**
- Strictement **unidirectionnel** (serveur → client) : toute action du client passe par une requête séparée.
- En HTTP/1.1, les navigateurs limitent le nombre de connexions par domaine (6 en général) : c'est gênant si plusieurs onglets sont ouverts.
- Texte uniquement, pas de données binaires.

### 6.4 WebSocket natif

| Fichier | Rôle |
|---|---|
| [ws-upgrade.router.ts](../backend/src/realtime/ws-upgrade.router.ts) — `WsUpgradeRouter` | Seul écouteur `upgrade` du serveur HTTP ; route vers le bon `WebSocketServer` (`noServer: true`) selon le chemin (`/ws/orders`, `/ws/chat`) ; détruit la socket si le chemin est inconnu, répond `401` si le cookie de session est absent ou invalide |
| [order-ws.gateway.ts](../backend/src/order/order-ws.gateway.ts) — `OrderWsGateway` | À la connexion, rejoue les événements `id > after` ; ensuite, diffuse chaque nouvel événement à tous les clients connectés (`Set<WebSocket>`) |
| `startWebSocket()` | `new WebSocket('/ws/orders?after=...')`, `onmessage` → `applyEvent()` |

La connexion `/ws/orders` est en lecture seule. Le client ne se reconnecte pas automatiquement : après une coupure, il faut resélectionner le mode.

```mermaid
sequenceDiagram
    participant C as WebSocket
    participant R as WsUpgradeRouter
    participant G as OrderWsGateway
    participant Em as EventEmitter2

    C->>R: Upgrade /ws/orders?after=0
    R->>G: handleUpgrade (routé par chemin)
    G-->>C: événements manqués
    Em->>G: order_status_updated
    G-->>C: {"type":"order:status-updated", ...} (à tous les clients)
```

**Avantages**
- Duplex intégral : le client peut aussi envoyer des messages sur la même connexion (c'est ce que fait `/ws/chat`).
- Latence minimale, sans surcouche au-dessus des trames WebSocket.
- Contrôle total du format des messages (ici du JSON simple), sans protocole propriétaire.

**Inconvénients**
- Ni reconnexion ni rattrapage natifs : tout est à écrire à la main (ici, le rattrapage via `?after=`).
- Pas de salles natives : il faut gérer soi-même l'ensemble des clients connectés et la diffusion, d'où le `WsUpgradeRouter` quand plusieurs chemins partagent le même serveur HTTP.
- Certains proxys d'entreprise bloquent ou dégradent les upgrades WebSocket.

### 6.5 Socket.IO

| Fichier | Rôle |
|---|---|
| [realtime.gateway.ts](../backend/src/realtime/realtime.gateway.ts) — `RealtimeGateway` | Authentifie au handshake (middleware `server.use`), place le client dans les salles, diffuse `order:created` / `order:status-updated` à la salle `restaurant:main` |
| `startSocketIo()` | `io(origin)` (le cookie de session accompagne le handshake) ; à chaque `connect`, recharge la liste complète via `GET /api/orders`, puis applique les événements reçus |

Le rattrapage se fait en rechargeant la liste à la reconnexion (gérée par `socket.io-client`), et non par un curseur `eventId`.

```mermaid
sequenceDiagram
    participant C as socket.io-client
    participant G as RealtimeGateway
    participant Auth as SessionService
    participant REST as OrdersController
    participant Em as EventEmitter2

    C->>G: handshake (Cookie: resto_session=<JWT>)
    G->>Auth: authenticate(cookie)
    Auth-->>G: {id, name, role} (sinon connect_error)
    G->>G: join(restaurant:main, ...)
    C->>REST: GET /api/orders (snapshot)
    Em->>G: order_created
    G-->>C: order:created (salle restaurant:main)
```

Le gateway accepte aussi des commandes `order:create` et `order:status:update`, avec un accusé de réception (voir [§9](#9-événements-commandes-et-endpoints)). L'interface ne les utilise pas : elle crée et modifie les commandes en REST.

**Avantages**
- Salles natives : la diffusion ciblée et l'isolation se font sans registre de clients écrit à la main.
- Accusé de réception intégré à chaque `emit` : le client sait tout de suite si son action est acceptée, refusée ou en conflit.
- Reconnexion automatique, avec repli sur un autre transport (long polling HTTP) si WebSocket échoue.

**Inconvénients**
- Protocole propre au-dessus de WebSocket : il faut `socket.io-client`, un client WebSocket standard ne peut pas s'y connecter.
- Chaque message est un peu plus lourd qu'en WebSocket brut (encapsulation Engine.IO/Socket.IO).
- Avec plusieurs instances du serveur, il faudrait un adaptateur partagé (Redis, par exemple) pour que les salles restent cohérentes.

### 6.6 Récapitulatif

| Mécanisme | Route | Rattrapage | Reconnexion |
|---|---|---|---|
| Polling | `GET /api/orders` toutes les 4 s | Liste complète à chaque appel | Implicite |
| Long polling | `GET /api/orders/updates?after=` (25 s max) | Curseur `after` | Boucle client |
| SSE | `GET /api/orders/stream` | `Last-Event-ID` / `after` | Native (`EventSource`) |
| WebSocket | `/ws/orders?after=` | Curseur `after` à la connexion | Aucune |
| Socket.IO | `/socket.io/` | Rechargement REST à chaque `connect` | Native (`socket.io-client`) |

## 7. Chat

*(v2)* La messagerie a l'allure de **WhatsApp** ([chat.component.ts](../frontend/src/app/features/chat/chat.component.ts), [chat-socket.service.ts](../frontend/src/app/core/services/chat-socket.service.ts)).

**Liste des conversations**
- « **Général** » (avatar : logo du restaurant), toujours en haut, puis une conversation par commande non annulée.
- Avatar d'une commande : pastille ronde avec le **numéro de table en gras**, liseré de la couleur de l'état. Titre « **Table n° 12** », sous-titre « **Commande #A47C** » (4 derniers caractères de l'identifiant), aperçu du dernier message (« Bob : … ») et heure (« 14:32 », « Hier », « 12/10 »).
- Tri : un serveur voit d'abord « **Mes commandes** », puis « Autres commandes » ; la cuisine et le responsable voient « Commandes en cours ». Dans chaque section, la dernière activité en premier. Les commandes servies sont rangées dans « **Terminées** » (repliée), les annulées disparaissent.
- Sur mobile, la liste et la conversation s'affichent chacune en plein écran (bouton retour).

**Conversation** : bulles (les miennes à droite), nom de l'auteur en tête de série, heure dans la bulle, séparateurs de jour, champ arrondi. L'envoi passe par `chat:message:create` avec **accusé de réception** : le brouillon n'est vidé qu'une fois le message accepté ; limite de 1000 caractères avec compteur.

**Messages non lus**
- Stockés **côté serveur** (`ChatRead.lastReadAt` par utilisateur et par canal) : les compteurs sont les mêmes sur le téléphone et l'ordinateur d'une personne.
- `GET /api/chat/summary` renvoie, par canal, le dernier message et le nombre de messages **écrits par d'autres** après la dernière lecture. `POST /api/chat/:channelId/read` marque le canal lu (appel regroupé, 400 ms).
- Affichés sur chaque conversation, sur « Terminées », sur l'**onglet Chat** du menu (depuis tous les écrans) et dans le **titre de l'onglet du navigateur** (« (3) Chat · KitchUp »).
- Le service du chat reste connecté tant que la session est ouverte. Chaque `chat:message:created` met à jour l'aperçu et le compteur ; un message reçu dans la conversation ouverte et visible est marqué lu aussitôt. À chaque reconnexion, le résumé est rechargé.

Côté serveur, [chat.service.ts](../backend/src/chat/chat.service.ts) n'accepte que les canaux existants (`channelExists()` : le canal général ou `order-<id>` d'une commande existante), enregistre le message puis publie `chat_message_created`. `RealtimeGateway` le diffuse désormais à **toute l'équipe** (salle `restaurant:main`), pour que les compteurs bougent en direct. Ça n'ouvre aucun accès nouveau : tout utilisateur connecté pouvait déjà rejoindre n'importe quel canal existant.

Le backend expose aussi un chat en WebSocket natif, `/ws/chat` ([chat-ws.gateway.ts](../backend/src/chat/chat-ws.gateway.ts)) : l'auteur est l'utilisateur de la session vérifiée à l'upgrade, le serveur renvoie un accusé de réception et diffuse chaque nouveau message à tous les clients connectés. Aucun écran de l'interface ne l'utilise.

## 8. Salles Socket.IO et autorisations

À la connexion, le middleware d'authentification résout l'utilisateur à partir du cookie de session (rôle relu en base), puis `handleConnection` place le client dans :

| Salle | Qui |
|---|---|
| `restaurant:main` | Tout le monde — reçoit les événements de commande, de table et *(v2)* tous les messages du chat |
| `channel:restaurant-general` | Tout le monde |
| `restaurant:main:kitchen` | `cook`, `manager` |
| `restaurant:main:service` | `waiter`, `manager` |
| `channel:<id>` | Rejointe à la demande via `chat:channel:join`, si le canal existe |

Aucun événement n'est diffusé pour l'instant dans `restaurant:main:kitchen` ni `restaurant:main:service`.

Les droits sont définis une seule fois dans [order-authorization.service.ts](../backend/src/order/order-authorization.service.ts). Ils sont appliqués à la fois par `OrdersController` (REST) et par `RealtimeGateway` (Socket.IO) :

| Action | `waiter` | `cook` | `manager` |
|---|:---:|:---:|:---:|
| Créer une commande | ✅ | ❌ | ✅ |
| `→ in_preparation`, `→ ready` | ❌ | ✅ | ✅ |
| `ready → served` | ✅ | ❌ | ✅ |
| `served → ready` (annulation sous 30 s) | ✅ | ❌ | ✅ |
| `→ cancelled` | ❌ | ❌ | ✅ |
| Modifier les réglages du restaurant, téléverser le logo | ❌ | ❌ | ✅ |

Le contrôle `canUpdateStatus(role, requestedStatus, expectedStatus)` tient compte du statut de départ : `→ ready` vient de la cuisine, sauf depuis `served`, où c'est l'annulation du serveur.

Un refus renvoie `403 Forbidden` en REST et `{accepted: false, errorCode: 'forbidden'}` en Socket.IO.

## 9. Événements, commandes et endpoints

Les schémas Zod sont dans [shared/src/events](../shared/src/events).

**Événements émis par le serveur**

| Nom | Schéma | Diffusé par |
|---|---|---|
| `order:created` | `orderCreatedEventSchema` | Long polling, SSE, `/ws/orders`, Socket.IO |
| `order:status-updated` | `orderStatusUpdatedEventSchema` | Long polling, SSE, `/ws/orders`, Socket.IO |
| `chat:message:created` | `chatMessageCreatedEventSchema` | Socket.IO (salle `restaurant:main`), `/ws/chat` |
| `table:updated` | `tableUpdatedEventSchema` (état complet de la table + `action`) | Socket.IO |

**Commandes Socket.IO reçues par le serveur** (avec un accusé `{accepted, errorCode?}`)

| Nom | Schéma | Codes d'erreur |
|---|---|---|
| `order:create` | `orderCreateCommandSchema` | `forbidden`, `invalid_payload` (dont plat inconnu), `server_error` |
| `order:status:update` | `orderStatusUpdateCommandSchema` | `forbidden`, `invalid_payload`, `conflict`, `invalid_transition`, `not_found`, `server_error` |
| `chat:message:create` | `chatMessageCreateCommandSchema` | `forbidden`, `invalid_payload`, `unknown_channel`, `server_error` |
| `chat:channel:join` | — | `forbidden`, `invalid_payload`, `unknown_channel` |

**Endpoints REST** (préfixe global `/api`, défini dans [main.ts](../backend/src/main.ts))

| Méthode | Route | Accès |
|---|---|---|
| `POST` | `/api/auth/login` | Public — 5 requêtes / minute / IP ; ouvre une session, pose les cookies d'accès et de refresh |
| `POST` | `/api/auth/refresh` | Public (cookie de refresh) — rotation : nouveaux tokens d'accès et de refresh |
| `POST` | `/api/auth/logout` | Public — révoque la session côté serveur et supprime les deux cookies |
| `GET` | `/api/auth/me` | Session — utilisateur courant |
| `GET` | `/api/users` | Session — `{id, name, role}` uniquement |
| `GET` | `/api/menu-items` | Session |
| `GET` | `/api/orders` | Session |
| `GET` | `/api/orders/updates?after=` | Session |
| `GET` | `/api/orders/stream` | Session |
| `POST` | `/api/orders` | Session, rôle `waiter` ou `manager` |
| `PATCH` | `/api/orders/:id/status` | Session, selon la transition (§8) |
| `GET` | `/api/chat/:channelId/messages` | Session, canal existant (sinon `404`) |
| `GET` | `/api/chat/summary` | Session — dernier message et non-lus par canal *(v2)* |
| `POST` | `/api/chat/:channelId/read` | Session, canal existant — marque le canal lu *(v2)* |
| `GET` | `/api/restaurant` | **Public** — nom, logo, délai d'annonce, niveaux et zones, postes *(v2)* |
| `PATCH` | `/api/restaurant` | `manager` — nom, logo, délai, seuils des postes *(v2)* |
| `POST` | `/api/restaurant/logo` | `manager` — fichier `logo` PNG, JPEG ou WebP, 2 Mo maximum *(v2)* |
| `GET` | `/api/tables` | Session |
| `POST` | `/api/tables/:number/seat` | `waiter` ou `manager` — installer / accueillir une réservation |
| `PATCH` | `/api/tables/:number/guests` | `waiter` ou `manager` — ajuster le nombre de personnes |
| `POST` | `/api/tables/:number/release` | `waiter` ou `manager` — libérer (aucune commande en cours) |
| `POST` | `/api/tables/:number/reserve` | `waiter` ou `manager` |
| `POST` | `/api/tables/:number/cancel-reservation` | `waiter` ou `manager` |

`/ws/orders`, `/ws/chat` et `/socket.io/` sont gérés en dehors du routeur HTTP de Nest ; ils exigent aussi la session (voir [§10](#10-sécurité)).

## 10. Sécurité

### 10.1 Authentification : token d'accès + refresh token

Une connexion ouvre une **session**, enregistrée en base (table `Session`). Elle repose sur deux tokens, tous deux dans des cookies `httpOnly` que le JavaScript de la page ne peut pas lire :

| | Token d'accès | Refresh token |
|---|---|---|
| Cookie | `resto_session` | `resto_refresh` |
| Contenu | JWT signé HS256 : `sub` (utilisateur), `sid` (session), `exp` | 48 octets aléatoires, opaques |
| Durée de vie | **15 min** | **7 jours**, renouvelés à chaque rotation |
| Envoyé à | toute l'origine (`Path=/`) : REST, SSE, WebSocket, Socket.IO | uniquement `/api/auth/*` (`Path=/api/auth`) |
| Stockage serveur | aucun (vérifié par signature) | **hash SHA-256** dans `RefreshToken`, jamais la valeur |
| Utilisation | à chaque requête | une seule fois (rotation) |

```mermaid
sequenceDiagram
    participant N as Navigateur
    participant A as AuthController
    participant S as SessionService
    participant DB as PostgreSQL

    N->>A: POST /api/auth/login {name, password}
    A->>DB: utilisateur + comparaison bcrypt
    A->>S: open(user)
    S->>DB: INSERT Session, INSERT RefreshToken(hash)
    A-->>N: 200 + Set-Cookie resto_session (15 min) + resto_refresh (7 j)
    N->>S: requêtes (Cookie: resto_session)
    S->>S: signature + expiration du JWT
    S->>DB: session non révoquée ? utilisateur et rôle actuels
    Note over N: 15 min plus tard, le token d'accès a expiré
    N->>A: requête → 401
    N->>A: POST /api/auth/refresh (Cookie: resto_refresh)
    A->>S: refresh()
    S->>DB: token marqué utilisé + nouveau RefreshToken
    A-->>N: 200 + nouveaux cookies resto_session et resto_refresh
    N->>A: requête rejouée → 200
```

| Fichier | Rôle |
|---|---|
| [session.service.ts](../backend/src/auth/session.service.ts) — `SessionService` | `open` (login), `authenticate` (vérifie un token d'accès), `refresh` (rotation), `close` (déconnexion), construction des cookies |
| [auth.module.ts](../backend/src/auth/auth.module.ts) | Configure `@nestjs/jwt` : HS256 uniquement, expiration 15 min, secret `JWT_SECRET` |
| [session.guard.ts](../backend/src/auth/session.guard.ts) — `SessionGuard` | Guard **global** : toute route REST exige un token d'accès valide, sauf celles marquées `@Public()` (login, refresh, logout) ; expose l'utilisateur via `@CurrentUser()` |
| [auth.controller.ts](../backend/src/auth/auth.controller.ts) | `POST /login`, `POST /refresh`, `POST /logout`, `GET /me` |
| [schema.prisma](../backend/prisma/schema.prisma) — `Session`, `RefreshToken` | Sessions et refresh tokens (hachés) |

**Rotation et détection de vol.** Chaque `POST /api/auth/refresh` consomme le refresh token présenté et en émet un nouveau. Le marquage « utilisé » est atomique (`updateMany … where usedAt = null`) : si deux requêtes arrivent en même temps, une seule fait la rotation.
- Token déjà utilisé, présenté **moins de 10 s** après : c'est presque toujours un autre onglet qui a rafraîchi au même moment. Le serveur renvoie seulement un nouveau token d'accès.
- Token déjà utilisé, présenté **après ce délai** : un token consommé ne devrait plus circuler, il a donc probablement été copié. **Toute la session est révoquée** : le voleur comme l'utilisateur légitime doivent se reconnecter.
- Token inconnu, expiré, ou session révoquée : `401`, et les deux cookies sont supprimés.

**Révocation immédiate.** Le token d'accès porte l'identifiant de session (`sid`), et chaque vérification relit cette session en base. Une déconnexion (`POST /api/auth/logout`) révoque la session côté serveur : un token d'accès copié avant la déconnexion est refusé **tout de suite**, sans attendre ses 15 min. Il en va de même pour une session révoquée après une réutilisation.

**Pourquoi des cookies plutôt qu'un en-tête `Authorization` ?** `EventSource` (SSE) et `new WebSocket()` ne permettent pas d'ajouter d'en-tête. Le cookie, lui, accompagne aussi ces connexions, ce qui donne **un seul mécanisme d'authentification pour les 5 transports**.

**Attributs des cookies**

| Attribut | Effet |
|---|---|
| `HttpOnly` | Le JavaScript de la page ne peut pas lire les tokens : une faille XSS ne permettrait pas de les voler |
| `SameSite=Strict` | Le navigateur ne les envoie pas sur une requête venant d'un autre site : protection contre le CSRF |
| `Secure` | Ajouté automatiquement quand la requête arrive en HTTPS (détecté via `X-Forwarded-Proto` du proxy) |
| `Path=/api/auth` (refresh) | Le refresh token ne part que vers les routes d'authentification, jamais vers le reste de l'API ni les WebSockets |

**Secret de signature.** Il est lu dans `JWT_SECRET`. S'il est absent, le backend génère au démarrage un secret aléatoire de 48 octets, jamais affiché, et le signale par un avertissement dans les logs. Les tokens d'accès en cours deviennent alors invalides à chaque redémarrage du backend. Les refresh tokens, eux, sont stockés en base et restent valables, donc le frontend obtient de nouveaux tokens d'accès **sans redemander de connexion**. En production, il faut définir `JWT_SECRET` (voir [.env.example](../.env.example)).

**Où le token d'accès est vérifié**

| Transport | Point de contrôle | Sans token valide |
|---|---|---|
| REST, long polling, SSE | `SessionGuard` (global) | `401 Unauthorized` |
| WebSocket natif (`/ws/orders`, `/ws/chat`) | [ws-upgrade.router.ts](../backend/src/realtime/ws-upgrade.router.ts), avant d'accepter l'upgrade | Réponse `401`, socket fermée |
| Socket.IO | Middleware `server.use()` dans [realtime.gateway.ts](../backend/src/realtime/realtime.gateway.ts) | `connect_error: unauthorized` |

Pour Socket.IO, l'authentification se fait dans un middleware, et non dans `handleConnection`. Ce dernier étant asynchrone, des messages pouvaient arriver avant la fin de la vérification. Avec le middleware, la connexion n'est acceptée qu'une fois l'utilisateur résolu.

**Côté frontend : renouvellement transparent**

- [auth.service.ts](../frontend/src/app/core/services/auth.service.ts) — `refresh()` : un seul appel à `/api/auth/refresh` à la fois. Les requêtes qui reçoivent un 401 en même temps attendent le même résultat.
- **Renouvellement anticipé** toutes les 10 min tant que l'utilisateur est connecté. Les connexions longues (SSE, WebSocket, Socket.IO) trouvent ainsi toujours un token valide quand elles se reconnectent.
- **Renouvellement à la demande**, quand un token d'accès a quand même expiré (onglet en veille, redémarrage du backend…) :

| Transport | Réaction au refus |
|---|---|
| HttpClient (actions, chargement des listes) | [auth.interceptor.ts](../frontend/src/app/core/interceptors/auth.interceptor.ts) : sur `401`, refresh puis **requête rejouée** une fois |
| Polling, long polling (`fetch`) | Sur `401`, refresh puis requête suivante |
| SSE | Sur un refus, `EventSource` abandonne définitivement : refresh, puis réouverture du flux à partir du dernier événement reçu |
| WebSocket natif | Upgrade refusé avant ouverture : refresh puis une nouvelle tentative |
| Socket.IO (commandes et chat) | `connect_error: unauthorized` : refresh puis `socket.connect()` |

- Si le refresh échoue (session révoquée, ou plus de 7 jours sans activité), l'utilisateur revient à l'écran de connexion.
- [auth.guard.ts](../frontend/src/app/core/guards/auth.guard.ts) : avant d'ouvrir `/orders` ou `/chat`, vérifie une fois par chargement de page que la session est valide (`GET /api/auth/me`, avec refresh automatique si besoin).
- Le `localStorage` ne garde que `{id, name, role}` pour l'affichage. Il ne donne aucun droit côté serveur.

### 10.2 Autorisations

- L'identité vient **toujours** de la session, jamais d'une valeur envoyée par le client. Le `waiterId` d'une commande et l'auteur d'un message de chat sont ceux de l'utilisateur connecté, et le schéma de création de commande n'accepte même pas de `waiterId`.
- Le rôle est relu en base à chaque vérification du token d'accès : un changement de rôle ou une suppression de compte s'applique immédiatement.
- Les droits par rôle sont centralisés dans `OrderAuthorizationService` (voir [§8](#8-salles-socketio-et-autorisations)) et appliqués de la même façon en REST et en Socket.IO.
- **Canaux de chat** : seuls le canal général et les canaux `order-<id>` de commandes existantes sont acceptés, pour l'historique (`404` sinon), l'envoi et `chat:channel:join` (`unknown_channel`).

### 10.3 Protection du login

- Mots de passe hachés avec **bcrypt** (coût 10), jamais renvoyés : `GET /api/users` n'expose que `{id, name, role}`.
- Message identique, que le nom soit inconnu ou le mot de passe faux. Quand le nom n'existe pas, le serveur fait quand même une comparaison bcrypt sur un hash factice : la durée de réponse ne révèle donc pas si un compte existe.
- **Limitation des tentatives** (`@nestjs/throttler`) : 5 requêtes de login par minute et par adresse IP, puis `429 Too Many Requests`. L'écran de connexion affiche alors « Trop de tentatives ». Le backend lit la vraie IP du client dans les en-têtes du proxy (`trust proxy` limité aux adresses du réseau privé Docker).

### 10.4 Validation des entrées

Chaque entrée passe par un schéma Zod de [shared/](../shared/src) : [zod-validation.pipe.ts](../backend/src/common/zod-validation.pipe.ts) côté REST, `safeParse` dans les gateways. Les schémas fixent des **tailles maximales**, pour qu'un client ne puisse pas remplir la base :

| Champ | Limite |
|---|---|
| `tableNumber` | 1 à 999 |
| Plats par commande | 1 à 50, quantité 1 à 99 |
| Contraintes d'un plat | 10 au maximum, 200 caractères chacune |
| Message de chat | 1 à 1000 caractères (espaces retirés aux extrémités) |
| Identifiants (`channelId`, `clientMessageId`…) | 100 caractères |
| Login | nom 100, mot de passe 72 caractères (limite de bcrypt) |

Un plat inexistant dans une commande renvoie `400 Bad Request` (au lieu d'une erreur 500 de la base).

### 10.5 Réseau et en-têtes HTTP

- **Pas de CORS** : le frontend et l'API sont sur la même origine derrière le proxy. Aucune autre origine n'est autorisée, ni en REST, ni en Socket.IO.
- **En-têtes de sécurité** ajoutés par le proxy ([proxy/nginx.conf](../proxy/nginx.conf)) :

| En-tête | Valeur / rôle |
|---|---|
| `Content-Security-Policy` | Scripts uniquement depuis l'origine (`script-src 'self'`) ; images locales et `www.themealdb.com` ; polices Google Fonts ; connexions (fetch, WebSocket) vers l'origine uniquement ; page non intégrable dans un iframe (`frame-ancestors 'none'`) |
| `X-Frame-Options: DENY` | Anti-clickjacking (navigateurs anciens) |
| `X-Content-Type-Options: nosniff` | Le navigateur ne devine pas le type d'un fichier |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | Caméra, micro et géolocalisation désactivés |

- Pour que la CSP n'ait pas besoin d'autoriser les scripts inline, le build Angular n'insère plus de CSS critique avec un `onload` inline (`inlineCritical: false` dans [angular.json](../frontend/angular.json)).
- `server_tokens off` (version de nginx masquée) et `x-powered-by` désactivé côté Express.
- **Secrets** : identifiants Postgres et `JWT_SECRET` lus depuis un `.env` non commité ([.env.example](../.env.example)), avec des valeurs de développement par défaut.
- Les ports de développement (`docker-compose.override.yml`) ne sont ouverts que sur `127.0.0.1`. En production, seul le port 80 du proxy est exposé.

### 10.6 Limites connues

- **Connexions longues** : une connexion SSE ou WebSocket déjà ouverte n'est pas coupée quand la session est révoquée. Le token n'est vérifié qu'à l'ouverture, alors que les requêtes REST sont refusées immédiatement.
- **Pas de durée maximale absolue** : une session utilisée au moins une fois par semaine reste ouverte indéfiniment, puisque chaque rotation repousse l'expiration de 7 jours. On pourrait ajouter une limite (par exemple 30 jours) sur `Session`.
- **Pas de « déconnecter tous mes appareils »** : les sessions d'un utilisateur sont en base, et ce serait une simple révocation par `userId`, mais aucune route ne le propose.
- Les sessions révoquées restent en base : un nettoyage périodique serait à prévoir.
- **Compteur de tentatives en mémoire** : il est remis à zéro au redémarrage et n'est pas partagé entre plusieurs instances du backend (il faudrait un stockage Redis).
- **Pas de HTTPS** dans la configuration Docker fournie : le cookie ne reçoit l'attribut `Secure` que derrière un proxy HTTPS. À ajouter (certificat TLS) pour un déploiement réel.
- **Mots de passe de démonstration** faibles et identiques (`password123`), à remplacer hors démonstration.
- Tout utilisateur connecté peut lire et écrire dans tous les canaux de chat existants, quel que soit son rôle.
- *(v2)* **Logo téléversé** : le type est vérifié par les premiers octets du fichier (PNG, JPEG, WebP ; SVG refusé), 2 Mo maximum, nom de fichier généré par le serveur, ancien logo supprimé. Les images ne sont pas ré-encodées (les métadonnées EXIF sont conservées).

## 11. Déploiement Docker

```mermaid
flowchart LR
    Nav(["Navigateur"]) -->|":80"| Proxy["proxy (nginx)"]
    subgraph Réseau Docker
        Proxy -->|"/"| Front["frontend:80\nnginx + build Angular"]
        Proxy -->|"/api/*, /ws/*, /socket.io/*"| Back["backend:3000\nNestJS"]
        Back --> DB[("postgres:5432")]
    end
```

- [docker-compose.yml](../docker-compose.yml) : 4 services. Seul `proxy` publie un port (80).
- [docker-compose.override.yml](../docker-compose.override.yml) : chargé automatiquement en local, il ouvre en plus `3000` (backend), `4200` (frontend) et Postgres sur un port libre choisi par Docker (`docker compose port postgres 5432` pour le connaître, `POSTGRES_HOST_PORT` pour le fixer), uniquement sur `127.0.0.1`.
- [.env.example](../.env.example) : variables optionnelles (`POSTGRES_*`, `JWT_SECRET`) à copier dans un `.env` non commité.
- [proxy/nginx.conf](../proxy/nginx.conf) : `/api/orders/stream` est servi sans buffering, avec un `proxy_read_timeout` de 24 h. `/ws/` et `/socket.io/` transmettent les en-têtes `Upgrade`. Tout le reste va au frontend. Le proxy ajoute aussi les en-têtes de sécurité ([§10.5](#105-réseau-et-en-têtes-http)).
- *(v2)* **Un seul [Dockerfile](../Dockerfile)** à la racine, avec deux cibles (`backend`, `frontend`) utilisées par `docker-compose.yml`. Les étapes communes (`npm ci` du monorepo, compilation de `@resto/shared`) ne sont faites **qu'une fois**, puis le backend et le frontend se construisent **en parallèle**. Images **Alpine** (Node 22 et nginx), les plus légères ; le cache npm est conservé entre deux builds (`RUN --mount=type=cache`).
- L'image backend finale ne garde que le nécessaire à l'exécution (outils du frontend, de test et de compilation retirés) ; au démarrage, elle exécute `prisma migrate deploy`, puis `seed.js` (idempotent, via `upsert`), puis `node dist/main`. Le backend attend que Postgres soit prêt (`healthcheck` + `condition: service_healthy`).
- L'image frontend est un nginx alpine qui ne contient que le build Angular. Le build est **sans SSR** (l'application est rendue côté navigateur) : un seul bundle à produire, `index.html` servi directement. [frontend/nginx.conf](../frontend/nginx.conf) renvoie toute route inconnue vers `index.html`.
- [.dockerignore](../.dockerignore) exclut `node_modules`, les builds locaux, la documentation, les tests et les sources de design : le contexte envoyé à Docker reste léger.
- *(v2)* **Volume `uploads`** : le backend y écrit les logos téléversés (`UPLOADS_DIR=/app/uploads`), le frontend nginx le sert en lecture seule sous `/uploads/`. Pas de stockage objet. Le proxy accepte des requêtes jusqu'à 3 Mo (`client_max_body_size`).
- *(v2)* **PWA** : [frontend/nginx.conf](../frontend/nginx.conf) sert `ngsw-worker.js`, `ngsw.json`, `manifest.webmanifest` et `index.html` sans cache, pour que les mises à jour arrivent au rechargement.
- Le frontend utilise des chemins relatifs (`/api`) et construit les URL WebSocket à partir de `window.location` ([config.ts](../frontend/src/app/core/config.ts)).

## 12. Jumeau numérique de la salle (3D)

La page **`/salle`** (lien « Salle 3D » du tableau de commandes) montre la salle du restaurant en 3D, synchronisée en temps réel avec les tables et les commandes. Tous les rôles y ont accès. Le serveur et le responsable gèrent les tables ; la cuisine consulte.

### 12.1 Ce que montre la scène

- **Le plan de salle** : la salle, la terrasse (séparée par des jardinières), le bar et ses tabourets, la cuisine avec sa passe et ses lampes chauffantes, l'entrée. Les tables sont rondes, carrées ou rectangulaires, avec des chaises selon leur capacité.
- *(v2)* **Plusieurs niveaux** : rez-de-chaussée (salle, bar, terrasse), étage (salle de l'étage, salon) et toit-terrasse dans la démo. Un sélecteur affiche **un niveau à la fois**, avec le nombre de tables et un repère quand un plat y attend ; le bouton « **Tous les niveaux** » ouvre une **vue éclatée** en lecture seule. Choisir une **zone** recadre la caméra au plus près.
- *(v2)* **Annonce en salle** : un plat « Prêt au passe » depuis plus d'une minute (réglable : tout de suite, 30 s, 1, 2 ou 5 min) est annoncé à voix haute et signalé par un bandeau.
- **L'état de chaque table** : un anneau au sol et une étiquette de couleur (gris libre, bleu occupée, ambre réservée — palette v2). L'étiquette indique les convives sur la capacité (`3/4`), l'heure de réservation (`Résa 21:30`) et le nombre de commandes en cours (`1 cmd`).
- **Les clients** : un avatar assis par personne installée. Les avatars apparaissent et disparaissent en douceur quand des personnes arrivent ou partent.
- **Les serveurs** : deux avatars attendent à la passe. Une nouvelle commande en envoie un **prendre la commande à la table** ; une commande servie en envoie un **l'apporter avec un plateau**. Il passe par les allées et ne traverse pas les tables.
- **Le tableau de bord** : nombre de tables, tables occupées, libres et réservées, clients présents sur le nombre de places, commandes en cours.
- **Un indicateur de synchronisation** : « Synchronisé » ou « Reconnexion… ».

Navigation : glisser pour tourner, molette ou pincement pour zoomer, clic droit pour déplacer. La caméra ne peut ni passer sous le sol ni sortir du restaurant. **Cliquer sur une table** (plateau, chaise, convive ou étiquette) la met en surbrillance, avec un anneau pulsé, fait glisser la caméra vers elle et ouvre son panneau. Le bouton « Vue d'ensemble » ramène la caméra au départ. Chaque table existe aussi sous forme de bouton dans la barre du bas : ça sert à l'accès au clavier et sur mobile, et c'est le repli si WebGL est indisponible.

### 12.2 Panneau d'une table et actions

Le panneau affiche le numéro, la zone, la capacité et l'état, puis les places occupées, le nom du groupe et la durée d'installation. Il liste aussi les commandes de l'occupation en cours, avec leur statut, leur prix et le total de la table. Une commande se déplie pour montrer ses plats, ses précisions (« sans oignon ») et le serveur qui l'a prise, avec un lien **« Chat de la commande »** (`/chat?channel=order-<id>`).

| État | Actions (serveur, responsable) |
|---|---|
| Libre | **Installer des clients** (nombre de personnes, nom du groupe facultatif) · **Réserver** (nom, heure, nombre de personnes) |
| Réservée | Voir la réservation (« dans 45 min », « en retard de 10 min ») · **Accueillir les clients** (la réservation devient l'occupation, avec le nom du groupe) · **Annuler la réservation** *(confirmation)* |
| Occupée | **Ajouter ou retirer des personnes** · **Nouvelle commande** (formulaire du serveur avec la table pré-remplie) · **Libérer la table** *(confirmation)* |

La cuisine voit le même panneau en **consultation seule**. Les actions sensibles (libérer, annuler une réservation) ouvrent une fenêtre de confirmation. La touche Échap ferme la fenêtre, puis le panneau.

### 12.3 Règles métier

Elles sont toutes dans [table.service.ts](../backend/src/tables/table.service.ts). Le frontend n'en contient aucune : il affiche seulement les refus du serveur.

```mermaid
stateDiagram-v2
    [*] --> free
    free --> occupied : installer
    free --> reserved : réserver
    reserved --> occupied : accueillir
    reserved --> free : annuler la réservation
    occupied --> occupied : ajouter / retirer des personnes
    occupied --> free : libérer (aucune commande en cours)
```

- **Capacité** : jamais plus de personnes que de places (`422`, « La table 4 accueille 2 personnes au maximum. »).
- **Fin de service** : impossible de libérer une table qui a une commande à valider ou en préparation (`409`, « Impossible de libérer la table 5 : 1 commande est encore en cours. »).
- **Concurrence** : chaque action indique l'état attendu, et l'écriture est conditionnelle (`updateMany … where status = attendu`). Si deux personnes installent des clients à la même table au même instant, une seule réussit. L'autre reçoit « La table 11 a changé d'état entre-temps : elle est maintenant « Occupée ». ».
- **Droits** : seuls le serveur et le responsable peuvent agir ([tables.controller.ts](../backend/src/tables/tables.controller.ts)). La cuisine reçoit `403`.
- **Commandes** : elles restent rattachées par `Order.tableNumber`, comme avant, sans clé étrangère. Le panneau montre celles passées depuis l'installation des clients, plus toute commande encore active.

### 12.4 Synchronisation temps réel

La fonctionnalité réutilise le chemin déjà en place pour les commandes : **`EventLogService` → `EventEmitter2` → `RealtimeGateway` (Socket.IO)**.

```mermaid
sequenceDiagram
    participant S as Serveur (navigateur)
    participant API as TablesController
    participant T as TableService
    participant L as EventLogService
    participant G as RealtimeGateway
    participant R as Responsable / Cuisine

    S->>API: POST /api/tables/5/seat {guests: 2, expectedStatus: free}
    API->>T: seat() — rôle, état, capacité
    T->>T: UPDATE … WHERE status = 'free'
    T->>L: publish('table_updated', état complet + action)
    L-->>G: EventEmitter2
    G-->>R: table:updated (salle restaurant:main)
    API-->>S: 200 + état de la table (affiché tout de suite)
    R->>R: scène, panneau et tableau de bord mis à jour
```

- [floor-state.service.ts](../frontend/src/app/core/services/floor-state.service.ts) — `FloorStateService` ouvre une connexion Socket.IO, authentifiée par le cookie de session (voir [§10.1](#101-authentification--token-daccès--refresh-token)). Il écoute `table:updated`, `order:created` et `order:status-updated`.
- **État initial et reconnexion** : à **chaque** `connect`, y compris après une reconnexion automatique de Socket.IO, les tables et les commandes sont rechargées par REST (`GET /api/tables`, `GET /api/orders`). Un changement manqué pendant une coupure est ainsi rattrapé. C'est vérifié en modifiant une table en base pendant que le backend était arrêté.
- **Ordre des événements** : un état plus ancien que celui déjà connu (`updatedAt`) est ignoré.
- **Réponse immédiate** : la personne qui agit voit l'état renvoyé par l'API sans attendre l'écho temps réel. En cas d'erreur, la page se réaligne sur le serveur.
- Les tables n'ont pas de mode de réception à choisir, comme le chat : Socket.IO apporte les salles, la reconnexion automatique et l'authentification au handshake.

### 12.5 Fichiers

| Fichier | Rôle |
|---|---|
| [schema.prisma](../backend/prisma/schema.prisma) — `RestaurantTable` | Table : capacité, zone, position, forme, état, convives, groupe, réservation |
| [seed.js](../backend/prisma/seed.js) | Démo « Brasserie du Marché » : 3 niveaux, 6 zones, 28 tables, 4 postes, 18 plats, 4 comptes et quelques commandes en cours. Les positions viennent du seed, l'état n'est jamais écrasé par un nouveau seed |
| [table.service.ts](../backend/src/tables/table.service.ts) | Règles métier et publication de `table_updated` |
| [tables.controller.ts](../backend/src/tables/tables.controller.ts) | Endpoints `/api/tables` et droits par rôle |
| [table.schema.ts](../shared/src/table/table.schema.ts) | Schémas Zod partagés (état, événement, actions) |
| [floor-state.service.ts](../frontend/src/app/core/services/floor-state.service.ts) | État synchronisé de la salle |
| [floor-scene.ts](../frontend/src/app/features/floor/floor-scene.ts) | Scène Three.js, indépendante d'Angular : décor, tables, avatars, caméra, sélection, animations |
| [floor.component.ts](../frontend/src/app/features/floor/floor.component.ts) | Page : tableau de bord, légende, barre des tables, lien entre l'état et la scène |
| [table-panel.component.ts](../frontend/src/app/features/floor/table-panel.component.ts) | Panneau et actions d'une table |

### 12.6 Performances

- **Three.js est chargé à la demande** (import dynamique) : 124 kB gzippés, uniquement en ouvrant `/salle`. Le chargement initial de l'application ne change pas.
- **Aucun modèle ni image à télécharger** : tout est fait de formes simples, et les textures du parquet et des dalles sont dessinées par le code dans un canvas.
- **Géométries et matériaux partagés** : une seule copie en mémoire graphique par forme. Les bouteilles du bar sont dessinées en un seul appel (`InstancedMesh`).
- **La boucle de rendu tourne hors d'Angular** (`runOutsideAngular`) : pas de détection de changement à chaque image. Le navigateur suspend la boucle quand l'onglet est masqué.
- **Petits écrans** : ombres et résolution réduites (densité de pixels limitée à 1,5).
- **`prefers-reduced-motion`** : pas de vol de caméra ni de déplacement des serveurs.
- **Nettoyage** : la scène est libérée (géométries, matériaux, textures, contexte WebGL) quand on quitte la page. Sans WebGL, un message s'affiche et la barre des tables reste utilisable.

### 12.7 Limites

- Le plan de salle (niveaux, zones, tables) est défini dans le seed : il n'existe pas encore d'éditeur ([§16](#16-axes-damélioration-et-dévolution)).
- Le décor 3D des étages est générique (styles `ground`, `indoor`, `rooftop`) : il ne reproduit pas l'architecture réelle d'un restaurant.
- Une commande peut être passée pour une table libre : la règle existante des commandes n'a pas été modifiée. Elle apparaît dans le panneau de cette table.
- Les déplacements des serveurs sont une **animation locale** déclenchée par les événements de commande. Ils ne reflètent pas la position réelle du personnel et ne sont pas synchronisés image par image entre les écrans.
- Il n'y a ni nom ni coordonnées des clients : l'application ne connaît que le nombre de personnes, le nom du groupe et celui de la réservation.

## 13. Interface et design system

*(v2)* L'interface a été entièrement redessinée (direction « **Ardoise** ») pour passer d'un prototype à une application professionnelle.

### 13.1 Tokens et thèmes

- Tout le style repose sur des **variables CSS** dans [styles.css](../frontend/src/styles.css), en `oklch` : fond, surfaces, texte, lignes, accent, et une couleur par état (à préparer, en préparation, prête, annulée).
- **Mode clair, mode sombre ou système**, au choix dans le menu ([theme.service.ts](../frontend/src/app/core/services/theme.service.ts)). Le choix est mémorisé (`localStorage`) et appliqué avant l'affichage par [theme-init.js](../frontend/public/theme-init.js), un fichier externe car la CSP interdit les scripts inline.
- L'**écran cuisine reste toujours sombre** (tokens `--k-*`) : lisible à distance, il n'éblouit pas en cuisine.
- Composants communs : boutons, boutons-icônes, sélecteurs segmentés, pastilles, cartes, champs, compteurs, bandeaux, états vides, fenêtre du bas (*bottom sheet*) sur mobile.
- Polices IBM Plex Sans, Sans Condensed (titres, numéros de table) et Mono (heures, références).

### 13.2 Mise en page

- [app-shell.component.ts](../frontend/src/app/shared/app-shell/app-shell.component.ts) : **barre latérale** sur grand écran (logo et nom du restaurant, navigation, thème, installation, « Propulsé par KitchUp ») et **barre d'onglets en bas** sur téléphone, comme une application native. Respect des zones sûres (`safe-area-inset`).
- Chaque page place ses propres actions dans l'en-tête (attribut `shell-actions`).
- Dates et heures en français (`LOCALE_ID 'fr'`).

### 13.3 Accessibilité

- Contrastes calculés pour les deux thèmes : texte ≥ 4,5:1, bordures et éléments d'interface ≥ 3:1.
- Cibles tactiles d'au moins 44 px, focus visible, ordre de tabulation logique, fenêtres avec `role="dialog"`, `aria-modal` et fermeture par Échap.
- Changements annoncés aux lecteurs d'écran (`aria-live`, `role="status"` / `role="alert"`), statut jamais transmis par la seule couleur (texte et icône).
- `prefers-reduced-motion` : pas d'animation de caméra ni de mascotte.

## 14. Restaurant configurable

*(v2)* Première étape vers un logiciel pour **tout type de restaurant**. Pour l'instant, une installation = **un restaurant** ([§16](#16-axes-damélioration-et-dévolution) pour le multi-restaurant).

- **Service** : [restaurant.service.ts](../backend/src/restaurant/restaurant.service.ts) et [restaurant.controller.ts](../backend/src/restaurant/restaurant.controller.ts). `GET /api/restaurant` est public (la page de connexion affiche le nom et le logo) ; les modifications sont réservées au responsable.
- **Schémas partagés** : [restaurant.schema.ts](../shared/src/restaurant/restaurant.schema.ts) (`restaurantConfigSchema`, `updateRestaurantSchema` : seuil de retard > seuil d'alerte, délai d'annonce entre 0 et 600 s, logo limité à `/logos/…` ou `/uploads/…`).
- **Page Réglages** (`/reglages`, [settings.component.ts](../frontend/src/app/features/settings/settings.component.ts)) :
  - nom du restaurant ;
  - **logo** : 8 logos proposés en PNG ([public/logos/](../frontend/public/logos) : cloche, toque, couverts, feuille, flamme, tasse, vague, pizza), ou **téléversement** de son propre logo, enregistré dans le dossier `uploads` du frontend (aucun stockage objet) ;
  - **seuils par poste** : minutes avant l'alerte (ambre) et le retard (rouge), 8 / 15 min par défaut. Un ticket sur plusieurs postes suit le seuil du poste le plus rapide ;
  - **délai d'annonce en salle** d'un plat prêt.
- **Niveaux, zones, postes** : en base (`FloorLevel`, `FloorZone`, `KitchenStation`), créés par le seed ; chaque plat est rattaché à un poste (`MenuItem.stationId`).
- Côté frontend, [restaurant.service.ts](../frontend/src/app/core/services/restaurant.service.ts) garde la configuration en signal, utilisée par la cuisine, la salle, le menu et la connexion.

## 15. Page d'accueil, identité de marque et PWA

### 15.1 Identité KitchUp

- Nom : **KitchUp**, « la cuisine connectée ». Emblème : un **chef cuisinier souriant**, en dessin animé, qui fait sauter une crêpe ([kitchup-mark.svg](../frontend/public/brand/kitchup-mark.svg)), avec une version simplifiée pour les petites tailles ([kitchup-mark-simple.svg](../frontend/public/brand/kitchup-mark-simple.svg)).
- Déclinaisons : [favicon.svg](../frontend/public/favicon.svg), `favicon.ico` (16, 32, 48 px), icônes PWA 192 / 512 px, icône *maskable* Android, `apple-touch-icon` et image de partage 1024 px. Sources dans [frontend/design/logos/](../frontend/design/logos).
- Le logo **du restaurant** (§14) s'affiche dans l'application ; la marque KitchUp reste sur l'accueil, la connexion et « Propulsé par KitchUp ».

### 15.2 Page d'accueil

[landing.component.html](../frontend/src/app/features/landing/landing.component.html), route publique `/` :
- héros avec la mascotte, un ticket cuisine et un téléphone de serveur reproduits en HTML ;
- un écran par poste (serveur, cuisine, salle), le parcours en 4 étapes, « Fait pour tous les restaurants », l'installation sur chaque appareil ;
- bouton **« Voir la démo »** vers la page de connexion, qui présente la démo « **Brasserie du Marché** » (3 niveaux, 28 tables, 4 postes) et ses comptes ;
- thème clair / sombre et mise en page adaptée au téléphone.

### 15.3 Application installable (PWA)

- [manifest.webmanifest](../frontend/public/manifest.webmanifest) : nom, icônes, couleurs, affichage `standalone`, démarrage sur `/orders`, raccourcis.
- **Service worker Angular** (`@angular/service-worker`, [ngsw-config.json](../frontend/ngsw-config.json)) : l'application, les icônes et les polices sont mises en cache ; `/api`, `/ws`, `/socket.io` et `/uploads` ne passent jamais par le cache. Activé seulement en production.
- **Invitation à installer** ([install-prompt.component.ts](../frontend/src/app/shared/install-prompt/install-prompt.component.ts)) : l'appareil et le navigateur sont détectés. À l'arrivée sur l'application, si elle n'est pas installée, un **popup « Installer »** s'ouvre après 2,5 s :
  - Chrome / Edge sur ordinateur et Android : fenêtre d'installation native (`beforeinstallprompt`) ;
  - iPhone / iPad : marche à suivre Partager → « Sur l'écran d'accueil » ;
  - autres navigateurs Android : marche à suivre par le menu ⋮.
  « Plus tard » ou un refus le masque 7 jours ; rien ne s'affiche une fois l'application installée.
- **Conditions** : HTTPS (ou `localhost`). Sur iPhone, pas de vibration ni de fenêtre d'installation native, et le son n'est autorisé qu'après une première interaction.

## 16. Axes d'amélioration et d'évolution

### 16.1 Améliorations à court terme

- **Numéro de commande lisible** (« N° 042 », remis à zéro chaque jour), utilisé sur le ticket, l'annonce vocale et le chat, à la place des 4 caractères de l'identifiant.
- **Notifications push** (Web Push) : prévenir le serveur d'un plat prêt ou d'un message même application fermée, y compris sur iPhone (PWA installée, iOS 16.4+).
- **Mode hors ligne** : mettre en file les commandes et les messages pendant une coupure, puis les envoyer au retour du réseau.
- **Photos des nouveaux plats** et redimensionnement / ré-encodage des logos téléversés (suppression des métadonnées).
- **Tests de bout en bout** (Playwright) sur les parcours clés et **audit d'accessibilité automatisé** (axe-core) dans la CI.
- **Sécurité** : HTTPS dans la configuration Docker, durée maximale absolue des sessions, « déconnecter tous mes appareils », coupure des sockets à la révocation de la session, limite de tentatives partagée (Redis), nettoyage des sessions révoquées ([§10.6](#106-limites-connues)).
- **Droits du chat** : réserver la conversation d'une commande au serveur concerné, à la cuisine et au responsable.

### 16.2 Évolutions fonctionnelles

- **Éditeur de plan de salle** : ajouter des niveaux, des zones et des tables, les déplacer à la souris, sans passer par le seed.
- **Éditeur de carte** : plats, prix, catégories, photos, allergènes, disponibilité (« épuisé »), menus et formules.
- **Gestion des postes** depuis les réglages (ajouter, renommer, réordonner), et envoi par plat (entrées puis plats : « réclamer la suite »).
- **Addition et encaissement** : ticket de table, partage de l'addition, export comptable ; à terme, lien avec une caisse certifiée.
- **Réservations en ligne** pour les clients, avec rappel et liste d'attente.
- **Commande par QR code** à table, envoyée en cuisine après validation du serveur.
- **Statistiques avancées** : temps de préparation par poste et export (le tableau de bord des ventes existe déjà : chiffre d'affaires, heures de pointe, plats, équipe).
- **Gestion du personnel** : comptes, rôles, invitations et mots de passe depuis l'application.

### 16.3 Vers un logiciel pour tous les restaurants

- **Multi-restaurant (*multi-tenant*)** : inscription d'un restaurant, isolation des données par `restaurantId`, sous-domaine ou URL par établissement, choix du logo à l'inscription.
- **Modèles par type d'établissement** (brasserie, pizzeria, restauration rapide, bar, traiteur) : postes, zones et étapes de service préconfigurés.
- **Stockage des fichiers** : passer du volume Docker à un stockage objet (S3 ou équivalent) quand il y aura plusieurs restaurants ou plusieurs instances.
- **Montée en charge** : plusieurs instances du backend derrière le proxy, avec un adaptateur Redis pour Socket.IO et le bus d'événements.
- **Internationalisation** : langues, devises et formats de date.
- **Abonnement** : offres, période d'essai, facturation.
