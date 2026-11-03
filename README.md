# RestoCommande

Tableau de commandes partagé en temps réel entre la salle, la cuisine et le responsable d'un restaurant, avec un chat d'équipe.

Le projet montre côte à côte les **5 mécanismes de communication temps réel** : Polling, Long polling, SSE, WebSocket natif et Socket.IO. On choisit le mécanisme en direct depuis l'interface, et un panneau de performance affiche les requêtes et les événements de chacun.

## Lancer le projet

Prérequis : [Docker](https://www.docker.com/) avec Docker Compose. Le port `80` doit être libre.

```bash
docker compose up -d --build
```

Ouvrez ensuite **http://localhost**.

Au premier démarrage, les migrations de la base et les données de démonstration s'appliquent toutes seules. Il n'y a rien d'autre à faire.

Pour arrêter : `docker compose down`. Pour repartir d'une base vide : `docker compose down -v`.

## Comptes de démonstration

Ces comptes de test sont créés automatiquement au démarrage par [`backend/prisma/seed.js`](backend/prisma/seed.js).

| Nom (identifiant) | Mot de passe | Rôle | Peut faire |
|---|---|---|---|
| `Bob Waiter` | `password123` | Serveur | Créer des commandes |
| `Chloe Cook` | `password123` | Cuisine | Faire avancer le statut (à préparer → en préparation → servie) |
| `Alice Manager` | `password123` | Responsable | Voir toutes les tables et annuler une commande |

Le mécanisme temps réel actif au lancement est le **WebSocket natif**. Le sélecteur de mode permet d'en changer.

Pour voir le temps réel, ouvrez deux navigateurs (ou une fenêtre privée) et connectez-vous avec deux rôles différents.

## Stack

| Partie | Technologies |
|---|---|
| Frontend | Angular 21 |
| Backend | NestJS 12, Socket.IO, ws |
| Données | PostgreSQL 16, Prisma |
| Contrat partagé | Schémas Zod (`shared/`) |
| Déploiement | Docker Compose, reverse proxy nginx |

## Structure

```
backend/    API NestJS : REST, SSE, WebSocket, Socket.IO
frontend/   Application Angular
shared/     Schémas Zod communs au backend et au frontend
proxy/      Reverse proxy nginx, seul point d'entrée (port 80)
docs/       Dossier technique
```

## Ports

En local, Docker Compose charge aussi `docker-compose.override.yml`. Ce fichier ouvre des ports supplémentaires pour le développement :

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
- le catalogue des événements, des commandes et des endpoints ;
- l'authentification, la validation et le déploiement Docker.
