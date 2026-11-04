# KitchUp : dossier de présentation

**Projet fil rouge · Moise AGANZE LWABOSHI**

Démo vidéo : https://youtu.be/TXPQmdtpRM4 · Détails techniques : [DOSSIER-TECHNIQUE.md](DOSSIER-TECHNIQUE.md)

## 1. Le problème

Dans un restaurant, la commande passe du serveur à la cuisine sur papier ou à la voix. Les tickets se perdent, la salle ne sait pas quand un plat est prêt, et le responsable n'a pas de vue d'ensemble pendant le service.

KitchUp relie trois écrans qui partagent le même état, mis à jour en direct : le téléphone du serveur, l'écran de la cuisine et le poste du responsable.

Le projet sert aussi de banc d'essai : la même application fonctionne avec **5 mécanismes temps réel** (polling, long polling, SSE, WebSocket, Socket.IO), choisis depuis l'interface, pour les comparer sur un cas réel.

## 2. Ce que fait l'application

| Rôle | Fonctionnalités |
|---|---|
| **Serveur** (téléphone) | Choisit la table, compose la commande depuis la carte en photos, ajoute des précisions (« sans oignon », « saignant »), l'envoie. Reçoit une alerte (bip, vibration ou voix) quand un plat est prêt. Marque la commande servie, annulable 30 s. |
| **Cuisine** (écran mural) | Tickets en 4 colonnes : à préparer, en préparation, prêtes au passe, servies. Filtre par poste (chaud, froid, pâtisserie, bar). Chrono par ticket, ambre puis rouge selon les seuils du poste. Annonce vocale des nouvelles commandes. |
| **Responsable** (ordinateur) | Liste de toutes les commandes du service : recherche, filtres de statut, tri, actions. Salle en 3D : état des tables, clients, réservations, déplacements des serveurs. Tableau de bord des ventes. Réglages du restaurant. |
| **Tous** | Chat d'équipe (général ou par commande), thème clair ou sombre, application installable (PWA). |

**Tableau de bord** (responsable) : sur aujourd'hui, 7 ou 30 jours, il affiche le chiffre d'affaires, le nombre de commandes, le panier moyen, le temps jusqu'au service et les annulations, comparés à la période précédente. S'y ajoutent la courbe du chiffre d'affaires, les commandes par heure, une carte de chaleur jour × heure, la répartition par catégorie, les plats les plus vendus et le chiffre par serveur. La journée en cours se met à jour en direct. La démo embarque 60 jours d'historique généré.

**Configurable** sans toucher au code : nom et logo du restaurant, niveaux et zones de la salle, postes de cuisine et leurs seuils de retard.

## 3. Cycle de vie d'une commande

```mermaid
stateDiagram-v2
    [*] --> pending: le serveur envoie
    pending --> in_preparation: la cuisine commence
    in_preparation --> ready: la cuisine annonce « prête »
    ready --> served: le serveur sert
    served --> ready: annulation du « servie » (30 s)
    pending --> cancelled: le responsable annule
    in_preparation --> cancelled
    ready --> cancelled
```

Chaque transition est vérifiée côté serveur : rôle autorisé, statut attendu (pour éviter que deux personnes modifient la même commande en même temps).

## 4. Architecture

```mermaid
flowchart LR
    Navigateur["Angular<br/>(serveur, cuisine, responsable)"] -->|HTTP| Proxy["nginx<br/>(seul point d'entrée)"]
    Proxy --> Front["Fichiers de l'app"]
    Proxy --> API["NestJS"]
    API --> DB[("PostgreSQL")]
    API --> Journal["Journal d'événements<br/>(table Event)"]
    Journal --> T["Polling · Long polling · SSE<br/>WebSocket · Socket.IO"]
    T -.->|mises à jour| Navigateur
```

| Couche | Choix | Rôle |
|---|---|---|
| Frontend | Angular 21 (signals), Three.js | Écrans par rôle, salle 3D, graphiques en SVG (sans bibliothèque) |
| Backend | NestJS 12, Prisma | API REST, 4 transports temps réel, règles métier |
| Contrat | Zod (`shared/`) | Mêmes schémas de validation côté front et back |
| Données | PostgreSQL 16 | Commandes, carte, salle, chat, sessions, journal d'événements |
| Déploiement | Docker Compose, nginx | 4 conteneurs ; seul le proxy est exposé |

**Principe central** : toute écriture passe par l'API REST et produit un événement numéroté dans un journal. Les 5 mécanismes ne font que transporter ces événements. Au démarrage, un client charge l'état courant et le numéro du dernier événement, puis reçoit la suite. Il ne rate rien, même après une coupure, et les 5 modes affichent exactement les mêmes données.

| Mécanisme | Principe | Coût |
|---|---|---|
| Polling | Le client redemande la liste toutes les 4 s | Simple, mais requêtes inutiles et jusqu'à 4 s de retard |
| Long polling | La requête reste ouverte jusqu'au prochain événement | Quasi instantané, une requête par événement |
| SSE | Flux HTTP du serveur vers le client | Natif et léger, sens unique |
| WebSocket | Connexion bidirectionnelle | Le plus réactif, reconnexion à gérer soi-même |
| Socket.IO | WebSocket + salles + reconnexion automatique | Le plus confortable, protocole propre |

Un panneau « Performance » affiche en direct les requêtes et la latence du mode choisi.

## 5. Données principales

| Table | Contenu |
|---|---|
| `Order`, `OrderItem` | Commande (table, serveur, statut, horodatage) et ses lignes (plat, quantité, précisions) |
| `MenuItem`, `KitchenStation` | Carte (prix, catégorie, photo, poste) et postes de cuisine (seuils de retard) |
| `RestaurantTable`, `FloorLevel`, `FloorZone` | Plan de salle : tables positionnées, niveaux, zones |
| `Event` | Journal append-only : base des 5 transports et du rattrapage |
| `ChatMessage`, `ChatRead` | Chat d'équipe et accusés de lecture |
| `User`, `Session`, `RefreshToken` | Comptes, rôles, sessions |
| `RestaurantSettings` | Nom, logo, réglages du restaurant |

## 6. Sécurité, en bref

- Sessions par cookies `httpOnly` : jeton d'accès de 15 min, et jeton de rafraîchissement à usage unique, renouvelé à chaque utilisation et révocable.
- Droits vérifiés côté serveur pour chaque action, selon le rôle.
- Connexion limitée à 5 tentatives par minute, mots de passe hachés (bcrypt).
- Toutes les entrées sont validées par Zod, avec des tailles maximales.
- Proxy : politique de sécurité du contenu stricte (scripts du site uniquement, seul YouTube en iframe), protection contre l'intégration dans une autre page, pas de port exposé hormis le 80.

## 7. Limites actuelles

- **Un seul restaurant** par installation.
- Pas d'encaissement ni d'addition, pas de réservation en ligne pour les clients.
- La carte, le plan de salle et les comptes se modifient par le seed, pas encore depuis l'interface (hors nom, logo et postes).
- Pas de HTTPS dans la configuration Docker fournie (à placer devant le proxy en production).
- Un seul backend : pour plusieurs instances, il faudra partager le bus d'événements et la limite de connexion (Redis).
- Les données de démo (commandes, historique, photos) sont générées pour la présentation.

## 8. Évolution : plusieurs restaurants

La base est déjà paramétrable (identité, salle, postes) ; il manque l'isolation des données. Étapes, dans l'ordre :

1. **Isoler les données** : un `restaurantId` sur chaque table métier, filtré systématiquement côté serveur, et un utilisateur rattaché à un ou plusieurs restaurants.
2. **Isoler le temps réel** : une salle Socket.IO et un flux d'événements par restaurant, pour qu'aucune commande ne fuie d'un établissement à l'autre.
3. **Inscription d'un restaurant** : création du compte, choix d'un modèle (brasserie, pizzeria, restauration rapide, bar) qui préremplit postes, zones et carte de départ.
4. **Éditeurs dans l'interface** : carte, plan de salle (glisser-déposer des tables), équipe et rôles.
5. **Montée en charge** : plusieurs instances du backend derrière le proxy, avec Redis pour Socket.IO et le bus d'événements, et les fichiers (logos, photos) sur un stockage objet.
6. **Vue groupe** : un tableau de bord qui compare les établissements d'un même propriétaire.
