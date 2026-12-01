<p align="center">
  <img src="frontend/public/brand/kitchup-mark.svg" alt="" width="88" height="88" />
</p>

<h1 align="center">KitchUp</h1>

<p align="center">
  Prise de commande, écran cuisine, salle en 3D et tableau de bord, synchronisés en temps réel.
</p>

<p align="center">
  <a href="https://github.com/IrALm/web-temps-reel/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/IrALm/web-temps-reel/actions/workflows/ci.yml/badge.svg" /></a>
  <img alt="Playwright" src="https://img.shields.io/badge/Playwright-2EAD33?logo=playwright&logoColor=white" />
  <img alt="Vitest" src="https://img.shields.io/badge/Vitest-6E9F18?logo=vitest&logoColor=white" />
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
e2e/        Tests end-to-end (Playwright) sur la stack Docker complète
.github/    Intégration continue (GitHub Actions)
video/      Vidéo de démo (Remotion)
docs/       Dossier de présentation, dossier technique, captures
```

## Tests et intégration continue

Quatre niveaux de tests, du plus rapide au plus réaliste. Tous tournent dans la CI à chaque push sur `main` et à chaque pull request.

| Niveau | Outil | Ce qui est vérifié | Tests | Couverture |
|---|---|---|---|---|
| Unitaire backend | Vitest | Règles métier : transitions de commande, droits par rôle, conflits | 24 | indicative |
| Intégration backend | Vitest, Supertest, vrai PostgreSQL | L'API complète : sessions et cookies, droits par rôle, commandes, tables, logo, et les 5 transports temps réel (REST, SSE, long polling, WebSocket, Socket.IO) | 137 | **96,8 %** des lignes · 82,6 % des branches |
| Unitaire frontend | Vitest (Angular) | Services temps réel, authentification, écrans (commandes, cuisine, salle, chat, tableau de bord, réglages), graphiques | 297 | **91,9 %** des lignes · 81,9 % des branches |
| End-to-end | Playwright | Parcours réels sur la stack Docker de production : du serveur à la cuisine en direct, salle 3D, chat, hors ligne, les 5 modes temps réel, téléphone (Pixel 7), réglages, accessibilité (axe) | 38 | |

La couverture est mesurée à chaque exécution et la CI échoue si elle passe sous les seuils (backend : 95 % des lignes, 80 % des branches ; frontend : 88 % des lignes, 78 % des branches). La scène Three.js est exclue de la mesure du frontend : le WebGL ne tourne pas dans les tests unitaires, elle est vérifiée par les tests end-to-end.

### La CI

Le workflow [.github/workflows/ci.yml](.github/workflows/ci.yml) enchaîne 6 jobs. Chacun ne démarre que si ceux dont il dépend sont verts ; les trois du milieu tournent en parallèle. Le dernier affiche le bilan de toutes les étapes en carreaux (🟩 réussi, 🟥 échec, ⬜ non lancé), avec les tableaux de couverture, dans le résumé de l'exécution.

```mermaid
flowchart LR
    trigger(["Push sur main<br/>ou pull request"])

    quality["<b>1 · Lint et types</b><br/>Formatage Prettier<br/>Lint oxlint<br/>TypeScript back et front"]

    subgraph parallel["En parallèle"]
        direction TB
        unit["<b>2 · Tests unitaires</b><br/>Back : règles métier<br/>Front : services, écrans<br/>Couverture et seuils"]
        integration["<b>3 · Tests d'intégration</b><br/>API NestJS complète<br/>sur PostgreSQL 16<br/>REST, SSE<br/>WebSocket, Socket.IO<br/>Couverture et seuils"]
        build["<b>4 · Build de production</b><br/>NestJS et Angular<br/>Templates et budgets"]
    end

    e2e["<b>5 · End-to-end</b><br/>Images Docker de prod<br/>derrière le proxy nginx<br/>Playwright sur bureau<br/>et mobile, temps réel<br/>et accessibilité"]

    coverage[("Rapports<br/>de couverture")]
    report[("Traces, captures,<br/>vidéos, logs")]

    summary["<b>6 · Bilan</b><br/>Toutes les étapes<br/>en carreaux 🟩 🟥 ⬜"]

    trigger --> quality --> parallel --> e2e --> summary
    unit -.-> coverage
    integration -.-> coverage
    e2e -. "si échec" .-> report

    classDef start fill:#1f2937,stroke:#1f2937,color:#ffffff
    classDef gate fill:#e0e7ff,stroke:#4f46e5,color:#1e1b4b
    classDef tests fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef buildStep fill:#fef3c7,stroke:#d97706,color:#78350f
    classDef final fill:#fce7f3,stroke:#db2777,color:#831843
    classDef artifact fill:#f3f4f6,stroke:#9ca3af,color:#374151,stroke-dasharray:4 3

    class trigger start
    class quality gate
    class unit,integration tests
    class build buildStep
    class e2e final
    class summary gate
    class coverage,report artifact
    style parallel fill:transparent,stroke:#9ca3af,stroke-dasharray:6 4
```

Les exécutions obsolètes sont annulées à chaque nouveau push. Les changements limités à `docs/`, `video/` ou aux fichiers Markdown ne déclenchent pas la CI.

### Lancer les tests en local

| Commande | Effet |
|---|---|
| `npm run test:ci -w backend` | Tests unitaires backend, avec couverture |
| `npm run db:test:up -w backend` puis `npm run test:int:ci -w backend` | Tests d'intégration sur un PostgreSQL jetable (port `5434`, données en mémoire) |
| `npm run test:ci -w frontend` | Tests unitaires frontend, avec couverture et seuils |
| `cd e2e && npm ci && npx playwright install chromium` | Installation des tests end-to-end (une fois) |
| `cd e2e && npm run stack:up && npm test` | Stack Docker isolée (port `8089`) puis tests end-to-end |
| `npm run format:check` | Vérification du formatage (`npm run format` pour corriger) |

Les stacks de test ne touchent jamais la base de développement : `npm run db:test:down -w backend` et `cd e2e && npm run stack:down` les suppriment. La connexion est limitée à 5 tentatives par minute : attendre une minute entre deux lancements de la suite end-to-end.

## Développement

| Commande | Effet |
|---|---|
| `npm run build --workspace=frontend` | Build du frontend |
| `docker compose up -d --build` | Ouvre aussi en local `:4200` (front), `:3000/api` (back), `:5433` (Postgres) |

Secrets optionnels : copier [.env.example](.env.example) en `.env`.

## Documentation

- [Dossier de présentation](docs/DOSSIER.md) : fonctionnalités, architecture, évolutions.
- [Dossier technique](docs/DOSSIER-TECHNIQUE.md) : mécanismes temps réel en détail, sécurité, endpoints, salle 3D.
