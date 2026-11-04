<p align="center">
  <img src="frontend/public/brand/kitchup-mark.svg" alt="" width="88" height="88" />
</p>

<h1 align="center">KitchUp</h1>

<p align="center">
  Prise de commande, écran cuisine, salle en 3D et tableau de bord, synchronisés en temps réel.
</p>

<p align="center">
  <img alt="Angular" src="https://img.shields.io/badge/Angular_21-DD0031?logo=angular&logoColor=white" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" />
  <img alt="Three.js" src="https://img.shields.io/badge/Three.js-000000?logo=threedotjs&logoColor=white" />
  <img alt="NestJS" src="https://img.shields.io/badge/NestJS_12-E0234E?logo=nestjs&logoColor=white" />
  <img alt="Socket.IO" src="https://img.shields.io/badge/Socket.IO-010101?logo=socketdotio&logoColor=white" />
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL_16-4169E1?logo=postgresql&logoColor=white" />
  <img alt="Prisma" src="https://img.shields.io/badge/Prisma-2D3748?logo=prisma&logoColor=white" />
  <img alt="Zod" src="https://img.shields.io/badge/Zod-3E67B1?logo=zod&logoColor=white" />
  <img alt="Docker" src="https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white" />
  <img alt="nginx" src="https://img.shields.io/badge/nginx-009639?logo=nginx&logoColor=white" />
</p>

<p align="center">
  <a href="https://youtu.be/TXPQmdtpRM4"><img src="frontend/public/video/kitchup-demo-poster.jpg" alt="Vidéo de démonstration (2 min 26)" width="720" /></a><br />
  <sub>▶ <a href="https://youtu.be/TXPQmdtpRM4">Voir la démo en vidéo</a> (2 min 26)</sub>
</p>

## Ce que fait l'application

| Rôle | Écran | Ce qu'il fait |
|---|---|---|
| Serveur | Téléphone | Prend la commande à table (carte en photos, précisions), est prévenu quand le plat est prêt, le marque servi |
| Cuisine | Écran mural | Voit les tickets par colonne d'état et par poste (chaud, froid, pâtisserie, bar), avec chronos et seuils de retard |
| Responsable | Ordinateur | Suit toutes les commandes (tri, recherche), la salle en 3D et un tableau de bord des ventes |

Toutes les vues se mettent à jour en direct. Le mode de transport temps réel se choisit dans l'interface parmi **5** : polling, long polling, SSE, WebSocket, Socket.IO.

## Captures

| | |
|---|---|
| ![Prise de commande sur téléphone](docs/screenshots/serveur.jpg) | ![Écran cuisine](docs/screenshots/cuisine.jpg) |
| **Serveur** : carte en cartes, panier, envoi en cuisine | **Cuisine** : colonnes d'état, postes, chronos |
| ![Tableau de commandes du responsable](docs/screenshots/commandes.jpg) | ![Salle en 3D](docs/screenshots/salle-3d.jpg) |
| **Commandes** : recherche, filtres, tri | **Salle 3D** : tables, clients, serveurs, cuisine |
| ![Tableau de bord](docs/screenshots/dashboard.jpg) | ![Ventes par catégorie](docs/screenshots/dashboard-ventes.jpg) |
| **Tableau de bord** : chiffre d'affaires en direct, comparaison | **Ventes** : catégories, plats les plus commandés |

Autres captures : [accueil](docs/screenshots/landing.jpg) · [heures de pointe](docs/screenshots/dashboard-pointe.jpg) · [chat d'équipe](docs/screenshots/chat.jpg)

## Lancer

Prérequis : Docker avec Docker Compose, port `80` libre.

```bash
docker compose up -d --build
```

Puis ouvrir **http://localhost**. Les migrations, le restaurant de démo et 60 jours d'historique de ventes sont créés au démarrage.

Arrêter : `docker compose down` · repartir d'une base vide : `docker compose down -v`.

## Comptes de démo

Mot de passe commun : `password123`

| Identifiant | Rôle |
|---|---|
| `Bob Waiter`, `Inès Waiter` | Serveur |
| `Chloe Cook` | Cuisine |
| `Alice Manager` | Responsable (commandes, salle 3D, tableau de bord, réglages) |

Pour voir le temps réel : deux fenêtres (dont une privée), deux rôles différents.

## Structure

```
frontend/   Angular : écrans par rôle, salle 3D (Three.js), tableau de bord
backend/    NestJS : REST, SSE, WebSocket, Socket.IO, Prisma
shared/     Schémas Zod communs (contrat front / back)
proxy/      nginx, seul point d'entrée (port 80)
video/      Vidéo de démo (Remotion)
docs/       Dossier de présentation, dossier technique, captures
```

## Développement

| Commande | Effet |
|---|---|
| `npm test --workspace=backend` | Tests des règles métier (droits, transitions, conflits) |
| `npm run build --workspace=frontend` | Build du frontend |
| `docker compose up -d --build` | Ouvre aussi en local `:4200` (front), `:3000/api` (back), `:5433` (Postgres) |

Secrets optionnels : copier [.env.example](.env.example) en `.env`.

## Documentation

- [Dossier de présentation](docs/DOSSIER.md) : fonctionnalités, architecture, évolutions.
- [Dossier technique](docs/DOSSIER-TECHNIQUE.md) : mécanismes temps réel en détail, sécurité, endpoints, salle 3D.
