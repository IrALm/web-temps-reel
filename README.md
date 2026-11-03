# RestoCommande

Tableau de commandes partagé en temps réel entre la salle, la cuisine et le responsable d'un restaurant, avec un chat d'équipe.

Le projet montre côte à côte les **5 mécanismes de communication temps réel** : Polling, Long polling, SSE, WebSocket natif et Socket.IO. On choisit le mécanisme en direct depuis l'interface, et un panneau de performance affiche les requêtes et les événements de chacun.

La page **Salle 3D** (http://localhost/salle) est un jumeau numérique de la salle : tables, clients et serveurs en 3D, état de chaque table et commandes en direct. On y installe des clients, on réserve et on libère des tables, et tout est synchronisé chez tous les utilisateurs.

## Lancer le projet

Prérequis : [Docker](https://www.docker.com/) avec Docker Compose. Le port `80` doit être libre.

```bash
docker compose up -d --build
```

Ouvrez ensuite **http://localhost**.

Au premier démarrage, les migrations de la base et les données de démonstration s'appliquent toutes seules. Il n'y a rien d'autre à faire.

Pour arrêter : `docker compose down`. Pour repartir d'une base vide : `docker compose down -v`.

Aucune configuration n'est nécessaire. Pour fixer vos propres secrets (mot de passe Postgres, `JWT_SECRET` des sessions), copiez [.env.example](.env.example) en `.env`. Sans `JWT_SECRET`, un secret aléatoire est généré à chaque démarrage du backend, et les sessions sont renouvelées automatiquement, sans reconnexion.

### Images Docker

Un seul [Dockerfile](Dockerfile) construit les images `backend` et `frontend`. Les dépendances sont installées une seule fois, puis les deux images se construisent en parallèle. Toutes les images sont basées sur **Alpine**, la variante la plus légère.

| Image | Base | Taille affichée (`docker image ls`) | Contenu |
|---|---|---|---|
| `restocommande-backend` | `node:22-alpine` | ~676 Mo | API NestJS compilée et Prisma (migrations et accès à la base). Les outils de build, de test et du frontend sont retirés |
| `restocommande-frontend` | `nginx:alpine` | ~98 Mo | Application Angular compilée (quelques Mo) servie par nginx |
| `restocommande-proxy` | `nginx:alpine` | ~94 Mo | Reverse proxy et en-têtes de sécurité |

Docker Desktop affiche la taille compressée **et** décompressée : l'espace réel occupé est environ deux fois plus petit (~340 Mo pour le backend, ~50 Mo pour chaque image nginx). Dans le backend, l'essentiel vient de Node.js (~160 Mo) et de Prisma (~180 Mo), tous deux indispensables à l'exécution.

Le premier build télécharge les images de base et les paquets npm : sa durée dépend surtout de la connexion. Les builds suivants réutilisent le cache de Docker et ne prennent que quelques dizaines de secondes, tant que `package-lock.json` ne change pas.

Pour afficher la taille des images : `docker image ls "restocommande-*"`.


## Comptes de démonstration

Ces comptes de test sont créés automatiquement au démarrage par [`backend/prisma/seed.js`](backend/prisma/seed.js).

| Nom (identifiant) | Mot de passe | Rôle | Peut faire |
|---|---|---|---|
| `Bob Waiter` | `password123` | Serveur | Créer des commandes |
| `Chloe Cook` | `password123` | Cuisine | Faire avancer le statut (à préparer → en préparation → servie) |
| `Alice Manager` | `password123` | Responsable | Voir toutes les tables, faire avancer et annuler une commande |

Le mécanisme temps réel actif au lancement est le **WebSocket natif**. Le sélecteur de mode permet d'en changer.

Pour voir le temps réel, ouvrez deux navigateurs (ou une fenêtre privée) et connectez-vous avec deux rôles différents.

## Stack

| Partie | Technologies |
|---|---|
| Frontend | Angular 21, Three.js (salle 3D) |
| Backend | NestJS 12, Socket.IO, ws |
| Données | PostgreSQL 16, Prisma |
| Contrat partagé | Schémas Zod (`shared/`) |
| Déploiement | Docker Compose, reverse proxy nginx |

## Tests

```bash
npm test --workspace=backend
```

Tests unitaires des règles métier : droits par rôle, transitions de statut, conflits, plats inconnus.

## Structure

```
backend/    API NestJS : REST, SSE, WebSocket, Socket.IO
frontend/   Application Angular
shared/     Schémas Zod communs au backend et au frontend
proxy/      Reverse proxy nginx, seul point d'entrée (port 80)
docs/       Dossier technique
```

## Ports

En local, Docker Compose charge aussi `docker-compose.override.yml`. Ce fichier ouvre des ports supplémentaires pour le développement, accessibles uniquement depuis votre machine :

| URL | Service |
|---|---|
| http://localhost | Application, via le proxy (**à utiliser**) |
| http://localhost:4200 | Frontend seul |
| http://localhost:3000/api | Backend seul |
| `localhost:5433` | PostgreSQL (`restaurant` / `restaurant`) |

En production, seul `docker-compose.yml` est utilisé, et seul le port 80 est exposé :

```bash
docker compose -f docker-compose.yml up -d --build
```

## Documentation

Le **[dossier technique](docs/DOSSIER.md)** explique le reste en détail :

- le besoin client et les exigences ;
- les fonctionnalités par rôle ;
- l'architecture et le modèle de données ;
- le cycle de vie d'une commande ;
- chaque mécanisme temps réel : fonctionnement, fichiers, diagramme de séquence, avantages et inconvénients ;
- le chat, les salles Socket.IO et les autorisations ;
- la salle en 3D : scène, actions sur les tables, règles métier, synchronisation et performances ;
- le catalogue des événements, des commandes et des endpoints ;
- la sécurité (token d'accès et refresh token à rotation en cookies `httpOnly`, révocation, autorisations, protection du login, validation, en-têtes HTTP, limites connues) et le déploiement Docker.
