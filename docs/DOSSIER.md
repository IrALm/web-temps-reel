# RestoCommande — Dossier technique

**Présenté par : Moise AGANZE LWABOSHI**

---

RestoCommande est un tableau de commandes partagé en temps réel entre le serveur, la cuisine et le responsable d'un restaurant, avec un chat d'équipe. Les mises à jour des commandes peuvent être reçues par 5 mécanismes différents (Polling, Long polling, SSE, WebSocket natif, Socket.IO), sélectionnables en direct depuis l'interface.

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
10. [Authentification et validation](#10-authentification-et-validation)
11. [Déploiement Docker](#11-déploiement-docker)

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

### 1.3 Exigences non fonctionnelles

- Le serveur fait **autorité** sur les données : un client ne modifie jamais directement l'état partagé. Il demande une transition, que le serveur valide.
- L'identité d'un utilisateur ne vient jamais du contenu d'un message envoyé par le client : le serveur la résout toujours lui-même.
- Le client traite les événements de façon idempotente : recevoir deux fois le même événement n'a pas d'effet.
- Une modification concurrente est détectée et refusée, au lieu d'écraser silencieusement celle d'un autre client.
- Après une coupure réseau, les événements manqués sont rattrapés, pour les mécanismes qui le permettent.

## 2. Fonctionnalités et rôles

| Rôle | Compte de démo | Écran ([orders-board.component.html](../frontend/src/app/features/orders/orders-board.component.html)) |
|---|---|---|
| `waiter` | Bob Waiter | Formulaire de commande (n° de table, quantités par plat, contraintes du type « sans oignon ») + liste de ses propres commandes |
| `cook` | Chloe Cook | Colonnes « À préparer » / « En préparation » / « Servies », avec les boutons pour faire avancer le statut |
| `manager` | Alice Manager | Une carte par table, compteurs (en cours / servies / annulées), bouton « Annuler » sur les commandes non terminées |

Le mot de passe des comptes est `password123`. Les comptes et le menu sont créés par [seed.js](../backend/prisma/seed.js).

Fonctionnalités communes à tous les rôles :
- **sélecteur de mode** ([mode-selector.component.ts](../frontend/src/app/shared/mode-selector/mode-selector.component.ts)) pour choisir le mécanisme qui reçoit les mises à jour (WebSocket natif par défaut) ;
- **panneau de performance** ([performance-panel.component.ts](../frontend/src/app/shared/performance-panel/performance-panel.component.ts)), qui liste chaque requête, événement ou changement d'état de connexion, avec sa latence ;
- **carrousel de photos** des plats sur chaque commande ([order-photo-carousel.component.ts](../frontend/src/app/shared/order-photo-carousel/order-photo-carousel.component.ts)) ;
- **chat d'équipe** (page `/chat`), voir [§7](#7-chat).

Les routes `/orders` et `/chat` sont protégées par [auth.guard.ts](../frontend/src/app/core/guards/auth.guard.ts) : sans session, l'utilisateur est redirigé vers `/login`.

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
| `MenuItem` | `name`, `price`, `category`, `imageUrl` |
| `Order` | `tableNumber`, `waiterId`, `status`, `createdAt`, `updatedAt` |
| `OrderItem` | `orderId`, `menuItemId`, `quantity`, `constraints[]` |
| `ChatMessage` | `channelId`, `authorId`, `content` |
| `Event` | `id` (autoincrement), `type`, `payload` (JSON), `createdAt` |

Les photos du menu sont des fichiers locaux servis depuis [frontend/public/menu/](../frontend/public/menu), sauf celle de la Salade César, qui est une URL externe.

## 5. Cycle de vie d'une commande

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> in_preparation : cook ou manager
    pending --> cancelled : manager
    in_preparation --> served : cook ou manager
    in_preparation --> cancelled : manager
    served --> [*]
    cancelled --> [*]
```

[order.service.ts](../backend/src/order/order.service.ts) — `updateStatus(orderId, expectedStatus, requestedStatus)` :

```ts
const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['in_preparation', 'cancelled'],
  in_preparation: ['served', 'cancelled'],
  served: [],
  cancelled: [],
};
```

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
| [ws-upgrade.router.ts](../backend/src/realtime/ws-upgrade.router.ts) — `WsUpgradeRouter` | Seul écouteur `upgrade` du serveur HTTP ; route vers le bon `WebSocketServer` (`noServer: true`) selon le chemin (`/ws/orders`, `/ws/chat`) et détruit la socket si le chemin est inconnu |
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
| [realtime.gateway.ts](../backend/src/realtime/realtime.gateway.ts) — `RealtimeGateway` | Authentifie au handshake, place le client dans les salles, diffuse `order:created` / `order:status-updated` à la salle `restaurant:main` |
| `startSocketIo()` | `io(origin, {auth: {userId}})` ; à chaque `connect`, recharge la liste complète via `GET /api/orders`, puis applique les événements reçus |

Le rattrapage se fait en rechargeant la liste à la reconnexion (gérée par `socket.io-client`), et non par un curseur `eventId`.

```mermaid
sequenceDiagram
    participant C as socket.io-client
    participant G as RealtimeGateway
    participant Auth as AuthService
    participant REST as OrdersController
    participant Em as EventEmitter2

    C->>G: connect (auth: {userId})
    G->>Auth: findById(userId)
    Auth-->>G: {id, name, role} (sinon déconnexion)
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

Côté interface ([chat.component.ts](../frontend/src/app/features/chat/chat.component.ts), [chat-socket.service.ts](../frontend/src/app/core/services/chat-socket.service.ts)) :
- le chat passe **toujours par Socket.IO**, indépendamment du sélecteur de mode ;
- les canaux sont `restaurant-general` (« Général ») et un canal `order-<id>` pour chaque commande non annulée ;
- à l'ouverture d'un canal : historique chargé via `GET /api/chat/:channelId/messages`, puis `chat:channel:join` ;
- l'envoi se fait par `chat:message:create` ; seuls les messages du canal actif sont affichés ;
- les noms des auteurs viennent de `GET /api/users`.

Côté serveur, [chat.service.ts](../backend/src/chat/chat.service.ts) enregistre le message puis publie `chat_message_created`. `RealtimeGateway` le diffuse à la salle `channel:<channelId>`.

Le backend expose aussi un chat en WebSocket natif, `/ws/chat` ([chat-ws.gateway.ts](../backend/src/chat/chat-ws.gateway.ts)) : l'auteur est passé dans l'URL (`?authorId=`), le serveur renvoie un accusé de réception et diffuse chaque nouveau message à tous les clients connectés. Aucun écran de l'interface ne l'utilise.

## 8. Salles Socket.IO et autorisations

À la connexion (`handleConnection`), le rôle est lu en base à partir de `userId`, et le client rejoint :

| Salle | Qui |
|---|---|
| `restaurant:main` | Tout le monde — reçoit les événements de commande |
| `channel:restaurant-general` | Tout le monde |
| `restaurant:main:kitchen` | `cook`, `manager` |
| `restaurant:main:service` | `waiter`, `manager` |
| `channel:<id>` | Rejointe à la demande via `chat:channel:join` |

Aucun événement n'est diffusé pour l'instant dans `restaurant:main:kitchen` ni `restaurant:main:service`.

Les droits sont définis une seule fois dans [order-authorization.service.ts](../backend/src/order/order-authorization.service.ts). Ils sont appliqués à la fois par `OrdersController` (REST) et par `RealtimeGateway` (Socket.IO) :

| Action | `waiter` | `cook` | `manager` |
|---|:---:|:---:|:---:|
| Créer une commande | ✅ | ❌ | ✅ |
| `→ in_preparation`, `→ served` | ❌ | ✅ | ✅ |
| `→ cancelled` | ❌ | ❌ | ✅ |

Un refus renvoie `403 Forbidden` en REST et `{accepted: false, errorCode: 'forbidden'}` en Socket.IO.

## 9. Événements, commandes et endpoints

Les schémas Zod sont dans [shared/src/events](../shared/src/events).

**Événements émis par le serveur**

| Nom | Schéma | Diffusé par |
|---|---|---|
| `order:created` | `orderCreatedEventSchema` | Long polling, SSE, `/ws/orders`, Socket.IO |
| `order:status-updated` | `orderStatusUpdatedEventSchema` | Long polling, SSE, `/ws/orders`, Socket.IO |
| `chat:message:created` | `chatMessageCreatedEventSchema` | Socket.IO, `/ws/chat` |

**Commandes Socket.IO reçues par le serveur** (avec un accusé `{accepted, errorCode?}`)

| Nom | Schéma | Codes d'erreur |
|---|---|---|
| `order:create` | `orderCreateCommandSchema` | `forbidden`, `invalid_payload`, `server_error` |
| `order:status:update` | `orderStatusUpdateCommandSchema` | `forbidden`, `invalid_payload`, `conflict`, `invalid_transition`, `not_found`, `server_error` |
| `chat:message:create` | `chatMessageCreateCommandSchema` | `forbidden`, `invalid_payload`, `server_error` |
| `chat:channel:join` | — | `forbidden`, `invalid_payload` |

**Endpoints REST** (préfixe global `/api`, défini dans [main.ts](../backend/src/main.ts))

| Méthode | Route | Accès |
|---|---|---|
| `POST` | `/api/auth/login` | Public |
| `GET` | `/api/users` | Public — `{id, name, role}` uniquement |
| `GET` | `/api/menu-items` | Public |
| `GET` | `/api/orders` | Public |
| `GET` | `/api/orders/updates?after=` | Public |
| `GET` | `/api/orders/stream` | Public |
| `POST` | `/api/orders` | En-tête `x-user-id`, rôle `waiter` ou `manager` |
| `PATCH` | `/api/orders/:id/status` | En-tête `x-user-id`, selon la transition (§8) |
| `GET` | `/api/chat/:channelId/messages` | Public |

`/ws/orders`, `/ws/chat` et `/socket.io/` sont gérés en dehors du routeur HTTP de Nest.

## 10. Authentification et validation

- **Connexion** : [auth.service.ts](../backend/src/auth/auth.service.ts) compare le mot de passe au hash bcrypt et renvoie `{id, name, role}`. Le frontend stocke cette session dans `localStorage` ([auth.service.ts](../frontend/src/app/core/services/auth.service.ts)).
- **REST** : [auth.interceptor.ts](../frontend/src/app/core/interceptors/auth.interceptor.ts) ajoute `x-user-id` à chaque requête. Le serveur relit l'utilisateur et son rôle en base (`401` si l'en-tête est absent ou l'id inconnu). Le `waiterId` d'une commande vient toujours de cet utilisateur : le schéma de création n'accepte pas de `waiterId`.
- **Socket.IO** : `auth: {userId}` au handshake, avec la même résolution en base ; un id inconnu entraîne la déconnexion.
- **`/ws/chat`** : l'`authorId` de l'URL est utilisé tel quel, sans vérification en base.
- Il n'y a ni token ni signature : l'identifiant utilisateur sert seul de session.
- **Validation** : chaque entrée passe par un schéma Zod, via [zod-validation.pipe.ts](../backend/src/common/zod-validation.pipe.ts) en REST et `safeParse` dans les gateways.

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
- [docker-compose.override.yml](../docker-compose.override.yml) : chargé automatiquement en local, il ouvre en plus `5433` (Postgres), `3000` (backend) et `4200` (frontend).
- [proxy/nginx.conf](../proxy/nginx.conf) : `/api/orders/stream` est servi sans buffering, avec un `proxy_read_timeout` de 24 h. `/ws/` et `/socket.io/` transmettent les en-têtes `Upgrade`. Tout le reste va au frontend.
- [frontend/Dockerfile](../frontend/Dockerfile) : build Angular, puis copie des fichiers dans nginx (`index.csr.html` renommé en `index.html`). [frontend/nginx.conf](../frontend/nginx.conf) renvoie toute route inconnue vers `index.html`.
- [backend/Dockerfile](../backend/Dockerfile) : au démarrage, exécute `prisma migrate deploy`, puis `seed.js` (idempotent, via `upsert`), puis `node dist/main`.
- Le frontend utilise des chemins relatifs (`/api`) et construit les URL WebSocket à partir de `window.location` ([config.ts](../frontend/src/app/core/config.ts)).
