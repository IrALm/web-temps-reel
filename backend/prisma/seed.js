import {PrismaClient} from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

/**
 * Restaurant de démonstration : une brasserie généraliste sur trois niveaux
 * (rez-de-chaussée avec cuisine, bar et terrasse ; salle à l'étage et salon
 * privé ; toit-terrasse). Idempotent : relancé à chaque démarrage du
 * conteneur, il complète la base sans écraser ce que l'équipe a modifié
 * (réglages, état des tables, commandes).
 */
async function main() {
  const password = await bcrypt.hash('password123', 10);

  const users = [
    {id: 'seed-manager', name: 'Alice Manager', role: 'manager'},
    {id: 'seed-waiter', name: 'Bob Waiter', role: 'waiter'},
    {id: 'seed-waiter-2', name: 'Inès Waiter', role: 'waiter'},
    {id: 'seed-cook', name: 'Chloe Cook', role: 'cook'},
  ];
  for (const u of users) {
    await prisma.user.upsert({where: {id: u.id}, update: {}, create: {...u, password}});
  }

  // ------------------------------------------------------------ Réglages
  await prisma.restaurantSettings.upsert({
    where: {id: 1},
    update: {},
    create: {id: 1, name: 'Brasserie du Marché', logoUrl: '/logos/logo-cloche.png', salleAnnounceDelaySec: 60},
  });

  // ------------------------------------------------------------ Postes de cuisine
  const stations = [
    {id: 'chaud', name: 'Chaud', position: 0, warnMinutes: 8, lateMinutes: 15},
    {id: 'froid', name: 'Froid', position: 1, warnMinutes: 6, lateMinutes: 12},
    {id: 'patisserie', name: 'Pâtisserie', position: 2, warnMinutes: 6, lateMinutes: 12},
    {id: 'bar', name: 'Bar', position: 3, warnMinutes: 3, lateMinutes: 6},
  ];
  for (const {id, ...data} of stations) {
    // `update: {}` : les seuils réglés par le responsable ne sont jamais écrasés.
    await prisma.kitchenStation.upsert({where: {id}, update: {}, create: {id, ...data}});
  }

  // ------------------------------------------------------------ Carte
  // Photos locales servies par le frontend (frontend/public/menu/, crédits
  // dans CREDITS.md) : chaque plat de la démo a la sienne. Un plat ajouté
  // sans photo s'affiche avec un pictogramme.
  const menuItems = [
    {id: 'seed-salad', name: 'Salade César', price: 9, category: 'Entrées', stationId: 'froid', imageUrl: '/menu/salade-cesar.jpg'},
    {id: 'seed-mini-tacos', name: 'Mini tacos', price: 7, category: 'Entrées', stationId: 'chaud', imageUrl: '/menu/mini-tacos.jpg'},
    {id: 'seed-soupe-oignon', name: "Soupe à l'oignon gratinée", price: 8.5, category: 'Entrées', stationId: 'chaud', imageUrl: '/menu/soupe-oignon.jpg'},
    {id: 'seed-oeufs-mayo', name: 'Œufs mayonnaise', price: 6.5, category: 'Entrées', stationId: 'froid', imageUrl: '/menu/oeufs-mayonnaise.jpg'},
    {id: 'seed-burger', name: 'Burger végétarien', price: 12.5, category: 'Plats', stationId: 'chaud', imageUrl: '/menu/burger-vegetarien.jpg'},
    {id: 'seed-burger-gourmet', name: 'Burger gourmet bacon-cheddar', price: 15, category: 'Plats', stationId: 'chaud', imageUrl: '/menu/burger-gourmet.jpg'},
    {id: 'seed-burger-poulet', name: 'Burger poulet', price: 13.5, category: 'Plats', stationId: 'chaud', imageUrl: '/menu/burger-poulet.jpg'},
    {id: 'seed-burger-frites', name: 'Burger maison & frites', price: 14, category: 'Plats', stationId: 'chaud', imageUrl: '/menu/burger-frites.jpg'},
    {id: 'seed-tacos-boeuf', name: 'Tacos bœuf', price: 11, category: 'Plats', stationId: 'chaud', imageUrl: '/menu/tacos-boeuf.jpg'},
    {id: 'seed-entrecote', name: 'Entrecôte, frites maison', price: 22, category: 'Plats', stationId: 'chaud', imageUrl: '/menu/entrecote-frites.jpg'},
    {id: 'seed-saumon', name: 'Pavé de saumon, riz', price: 18, category: 'Plats', stationId: 'chaud', imageUrl: '/menu/saumon-riz.jpg'},
    {id: 'seed-mousse', name: 'Mousse au chocolat', price: 6.5, category: 'Desserts', stationId: 'patisserie', imageUrl: '/menu/mousse-chocolat.jpg'},
    {id: 'seed-tatin', name: 'Tarte Tatin, crème fraîche', price: 7.5, category: 'Desserts', stationId: 'patisserie', imageUrl: '/menu/tarte-tatin.jpg'},
    {id: 'seed-cafe-gourmand', name: 'Café gourmand', price: 8, category: 'Desserts', stationId: 'patisserie', imageUrl: '/menu/cafe-gourmand.jpg'},
    {id: 'seed-water', name: 'Eau gazeuse', price: 3, category: 'Boissons', stationId: 'bar', imageUrl: '/menu/eau-gazeuse.webp'},
    {id: 'seed-limonade', name: 'Limonade maison', price: 4.5, category: 'Boissons', stationId: 'bar', imageUrl: '/menu/limonade.jpg'},
    {id: 'seed-vin-rouge', name: 'Verre de vin rouge', price: 6, category: 'Boissons', stationId: 'bar', imageUrl: '/menu/vin-rouge.jpg'},
    {id: 'seed-cafe', name: 'Café', price: 2.5, category: 'Boissons', stationId: 'bar', imageUrl: '/menu/cafe.jpg'},
  ];
  for (const {id, ...data} of menuItems) {
    await prisma.menuItem.upsert({where: {id}, update: data, create: {id, ...data}});
  }

  // ------------------------------------------------------------ Niveaux et zones
  const levels = [
    {id: 'rdc', name: 'RDC', position: 0, style: 'ground'},
    {id: 'etage-1', name: '1er étage', position: 1, style: 'indoor'},
    {id: 'rooftop', name: 'Toit-terrasse', position: 2, style: 'rooftop'},
  ];
  const zones = [
    {key: 'salle', label: 'Salle', levelId: 'rdc', position: 0},
    {key: 'bar', label: 'Bar', levelId: 'rdc', position: 1},
    {key: 'banquettes', label: 'Banquettes', levelId: 'rdc', position: 2},
    {key: 'terrasse', label: 'Terrasse', levelId: 'rdc', position: 3},
    {key: 'salle-etage', label: "Salle de l'étage", levelId: 'etage-1', position: 0},
    {key: 'salon', label: 'Salon privé', levelId: 'etage-1', position: 1},
    {key: 'rooftop', label: 'Rooftop', levelId: 'rooftop', position: 0},
  ];
  for (const {id, ...data} of levels) {
    await prisma.floorLevel.upsert({where: {id}, update: data, create: {id, ...data}});
  }
  for (const {key, ...data} of zones) {
    await prisma.floorZone.upsert({where: {key}, update: data, create: {key, ...data}});
  }

  // ------------------------------------------------------------ Tables
  // Plan en mètres, chaque niveau fait 22 m × 16 m centré sur l'origine.
  // RDC : cuisine ouverte et passe au fond (z < -4,6), toilettes au fond à
  // gauche, bar au fond à droite, tables le long des baies à gauche, grande
  // table partagée au centre, banquettes contre le mur de droite, façade
  // vitrée avec entrée en z = 4,6 et terrasse sur la rue devant.
  const tables = [
    {number: 1, capacity: 4, zone: 'salle', shape: 'round', x: -6.4, z: -2.0},
    {number: 2, capacity: 4, zone: 'salle', shape: 'round', x: -6.4, z: 1.6},
    {number: 3, capacity: 6, zone: 'salle', shape: 'rect', x: -2.6, z: -2.0},
    {number: 4, capacity: 2, zone: 'salle', shape: 'square', x: -9.4, z: -2.0},
    {number: 5, capacity: 2, zone: 'salle', shape: 'square', x: -9.4, z: 1.4},
    // Table partagée, dans la longueur de la salle.
    {number: 6, capacity: 8, zone: 'salle', shape: 'rect', x: 1.6, z: 0.0, rotation: Math.PI / 2},
    {number: 29, capacity: 4, zone: 'salle', shape: 'round', x: -2.6, z: 1.9},
    {number: 30, capacity: 2, zone: 'salle', shape: 'round', x: 5.2, z: -1.4},
    {number: 31, capacity: 4, zone: 'salle', shape: 'round', x: 5.2, z: 1.9},
    // Mange-debout face au comptoir du bar.
    {number: 7, capacity: 2, zone: 'bar', shape: 'square', x: 6.6, z: -3.1},
    {number: 8, capacity: 2, zone: 'bar', shape: 'square', x: 8.8, z: -3.1},
    // Banquettes en vis-à-vis contre le mur de droite.
    {number: 32, capacity: 4, zone: 'banquettes', shape: 'rect', x: 9.75, z: -0.9},
    {number: 33, capacity: 4, zone: 'banquettes', shape: 'rect', x: 9.75, z: 1.2},
    {number: 34, capacity: 4, zone: 'banquettes', shape: 'rect', x: 9.75, z: 3.3},
    {number: 9, capacity: 4, zone: 'terrasse', shape: 'round', x: -7.5, z: 6.4},
    {number: 10, capacity: 4, zone: 'terrasse', shape: 'round', x: -3.8, z: 6.4},
    {number: 11, capacity: 6, zone: 'terrasse', shape: 'rect', x: 6.2, z: 6.4},
    // 1er étage : grande salle à gauche, salon privé à droite.
    {number: 12, capacity: 4, zone: 'salle-etage', shape: 'round', x: -8, z: -4},
    {number: 13, capacity: 4, zone: 'salle-etage', shape: 'round', x: -4, z: -4},
    {number: 14, capacity: 4, zone: 'salle-etage', shape: 'round', x: 0, z: -4},
    {number: 15, capacity: 2, zone: 'salle-etage', shape: 'square', x: -8, z: 0},
    {number: 16, capacity: 2, zone: 'salle-etage', shape: 'square', x: -4, z: 0},
    {number: 17, capacity: 6, zone: 'salle-etage', shape: 'rect', x: 0, z: 0},
    {number: 18, capacity: 4, zone: 'salle-etage', shape: 'round', x: -6, z: 4.5},
    {number: 19, capacity: 4, zone: 'salle-etage', shape: 'round', x: -1.5, z: 4.5},
    {number: 20, capacity: 10, zone: 'salon', shape: 'rect', x: 6.5, z: -2.5},
    {number: 21, capacity: 6, zone: 'salon', shape: 'rect', x: 6.5, z: 3},
    // Toit-terrasse.
    {number: 22, capacity: 2, zone: 'rooftop', shape: 'square', x: -8, z: -4},
    {number: 23, capacity: 2, zone: 'rooftop', shape: 'square', x: -4.5, z: -4},
    {number: 24, capacity: 4, zone: 'rooftop', shape: 'round', x: -1, z: -4},
    {number: 25, capacity: 4, zone: 'rooftop', shape: 'round', x: 3, z: -4},
    {number: 26, capacity: 6, zone: 'rooftop', shape: 'rect', x: -5, z: 2.5},
    {number: 27, capacity: 6, zone: 'rooftop', shape: 'rect', x: 2, z: 2.5},
    {number: 28, capacity: 4, zone: 'rooftop', shape: 'round', x: 7.5, z: 2.5},
  ];
  const minutesAgo = (m) => new Date(Date.now() - m * 60_000);
  const at = (h, min) => {
    const d = new Date();
    d.setHours(h, min, 0, 0);
    return d;
  };
  // État de départ réaliste, appliqué seulement à la création des tables.
  const initialState = {
    1: {status: 'occupied', guests: 3, groupName: 'Famille Durand', occupiedSince: minutesAgo(35)},
    2: {status: 'occupied', guests: 2, occupiedSince: minutesAgo(20)},
    3: {status: 'occupied', guests: 5, groupName: 'Anniversaire Léa', occupiedSince: minutesAgo(50)},
    4: {status: 'occupied', guests: 2, occupiedSince: minutesAgo(65)},
    6: {status: 'reserved', reservationName: 'M. Martin', reservationTime: at(20, 30), reservationGuests: 7},
    7: {status: 'occupied', guests: 2, occupiedSince: minutesAgo(12)},
    32: {status: 'occupied', guests: 4, groupName: 'Amis du club', occupiedSince: minutesAgo(18)},
    9: {status: 'occupied', guests: 4, groupName: 'Collègues', occupiedSince: minutesAgo(10)},
    13: {status: 'occupied', guests: 4, occupiedSince: minutesAgo(25)},
    17: {status: 'occupied', guests: 6, groupName: 'Famille Kone', occupiedSince: minutesAgo(40)},
    20: {status: 'reserved', reservationName: 'Séminaire Atlas', reservationTime: at(21, 0), reservationGuests: 10},
    24: {status: 'occupied', guests: 3, occupiedSince: minutesAgo(15)},
    27: {status: 'reserved', reservationName: 'Mme Diallo', reservationTime: at(20, 45), reservationGuests: 5},
  };
  for (const {number, ...layout} of tables) {
    await prisma.restaurantTable.upsert({
      where: {number},
      update: layout,
      create: {number, ...layout, ...(initialState[number] ?? {})},
    });
  }

  // ------------------------------------------------------------ Commandes de démonstration
  // Seulement sur une base vide : un service déjà en cours n'est jamais touché.
  if ((await prisma.order.count()) === 0) {
    const demo = [
      {table: 9, waiter: 'seed-waiter', status: 'pending', ago: 2, items: [['seed-burger-poulet', 2], ['seed-limonade', 2], ['seed-mini-tacos', 1]]},
      {table: 24, waiter: 'seed-waiter-2', status: 'pending', ago: 9, items: [['seed-entrecote', 1, ['saignant']], ['seed-saumon', 2], ['seed-vin-rouge', 3]]},
      {table: 1, waiter: 'seed-waiter', status: 'in_preparation', ago: 17, items: [['seed-burger-frites', 3, ['1 sans gluten']], ['seed-water', 2]]},
      {table: 13, waiter: 'seed-waiter-2', status: 'in_preparation', ago: 6, items: [['seed-soupe-oignon', 2], ['seed-salad', 2, ['sauce à part']]]},
      {table: 17, waiter: 'seed-waiter', status: 'ready', ago: 14, items: [['seed-burger-gourmet', 4, ['2 sans oignon']], ['seed-tacos-boeuf', 2]]},
      {table: 3, waiter: 'seed-waiter', status: 'served', ago: 32, items: [['seed-oeufs-mayo', 5], ['seed-cafe', 5]]},
      {table: 4, waiter: 'seed-waiter-2', status: 'served', ago: 45, items: [['seed-burger', 1], ['seed-tatin', 2]]},
    ];
    for (const o of demo) {
      await prisma.order.create({
        data: {
          tableNumber: o.table,
          waiterId: o.waiter,
          status: o.status,
          createdAt: minutesAgo(o.ago),
          items: {create: o.items.map(([menuItemId, quantity, constraints = []]) => ({menuItemId, quantity, constraints}))},
        },
      });
    }
  }

  const history = await seedHistory(tables.map((t) => t.number));

  console.log('Seed terminé :', {users: users.length, menuItems: menuItems.length, levels: levels.length, tables: tables.length, historyOrders: history});
  console.log('Mot de passe (en clair, démo uniquement) pour tous les comptes : password123');
}


// ------------------------------------------------------------ Historique des ventes
// 60 jours de service (midi et soir) pour que le tableau de bord du
// responsable ait des courbes, des heures de pointe et des comparaisons dès
// le lancement de la démo. Généré jour par jour, de façon reproductible
// (même graine = mêmes commandes) : un jour déjà présent n'est jamais
// regénéré, et les jours manquants (démo relancée plus tard) sont complétés.
// Aujourd'hui : seulement jusqu'à 20 minutes avant maintenant.
// Heures « murales » du restaurant : fuseau DEMO_TZ (Europe/Paris par défaut).

const HISTORY_DAYS = 60;
const DEMO_TZ = process.env.DEMO_TZ || 'Europe/Paris';

/** Plats tirés au hasard par catégorie, pondérés par leur popularité. */
const HISTORY_MENU = {
  entree: [['seed-salad', 5], ['seed-mini-tacos', 4], ['seed-soupe-oignon', 3], ['seed-oeufs-mayo', 2]],
  plat: [
    ['seed-burger-poulet', 7], ['seed-burger-gourmet', 6], ['seed-burger-frites', 6], ['seed-entrecote', 5],
    ['seed-tacos-boeuf', 4], ['seed-saumon', 4], ['seed-burger', 3],
  ],
  dessert: [['seed-mousse', 5], ['seed-tatin', 4], ['seed-cafe-gourmand', 4]],
  boisson: [['seed-limonade', 5], ['seed-water', 5], ['seed-vin-rouge', 6], ['seed-cafe', 4]],
};

/** Générateur pseudo-aléatoire déterministe (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rand, weighted) {
  const total = weighted.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [id, w] of weighted) if ((r -= w) <= 0) return id;
  return weighted[weighted.length - 1][0];
}

/** Valeur gaussienne approchée (somme de 3 uniformes), centrée sur 0, écart-type ~1. */
function gauss(rand) {
  return (rand() + rand() + rand() - 1.5) * 2;
}

/** Décalage (minutes) du fuseau du restaurant à une date donnée. */
function tzOffsetMinutes(date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: DEMO_TZ,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - date.getTime()) / 60000);
}

/** Date UTC correspondant à une heure murale (y, m, d, minutes depuis minuit) du restaurant. */
function wallClock(y, m, d, minutes) {
  const guess = new Date(Date.UTC(y, m, d, 0, minutes));
  return new Date(guess.getTime() - tzOffsetMinutes(guess) * 60000);
}

/** Jour (y, m, d, jour de semaine) du restaurant pour une date, décalé de `shift` jours. */
function wallDay(date, shift = 0) {
  const local = new Date(date.getTime() + tzOffsetMinutes(date) * 60000);
  const d = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + shift));
  return {y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), dow: d.getUTCDay()};
}

const pad2 = (n) => String(n).padStart(2, '0');

/** Commandes d'une journée : volume selon le jour de la semaine, pics à 12 h 45 et 20 h 30. */
function dayOrders(day, tableNumbers, until) {
  const key = `${day.y}${pad2(day.m + 1)}${pad2(day.d)}`;
  const rand = rng(Number(key));
  // Lundi calme, week-end chargé (dimanche surtout le midi).
  const lunchFactor = [1.25, 0.7, 0.9, 0.95, 1.0, 1.1, 1.2][day.dow];
  const dinnerFactor = [0.75, 0.65, 0.85, 0.95, 1.1, 1.45, 1.55][day.dow];
  const services = [
    {count: Math.round(17 * lunchFactor * (0.85 + rand() * 0.3)), peak: 12 * 60 + 45, spread: 35, from: 11 * 60 + 45, to: 14 * 60 + 30},
    {count: Math.round(27 * dinnerFactor * (0.85 + rand() * 0.3)), peak: 20 * 60 + 30, spread: 55, from: 18 * 60 + 45, to: 23 * 60},
  ];
  const waiters = ['seed-waiter', 'seed-waiter-2'];
  const orders = [];
  let n = 0;
  for (const s of services) {
    for (let i = 0; i < s.count; i++) {
      const minutes = Math.min(s.to, Math.max(s.from, Math.round(s.peak + gauss(rand) * s.spread)));
      const createdAt = wallClock(day.y, day.m, day.d, minutes);
      const guests = 1 + Math.floor(rand() * rand() * 6);
      const qty = new Map();
      const add = (id) => qty.set(id, (qty.get(id) ?? 0) + 1);
      for (let g = 0; g < guests; g++) {
        if (rand() < 0.88) add(pick(rand, HISTORY_MENU.plat));
        if (rand() < 0.38) add(pick(rand, HISTORY_MENU.entree));
        if (rand() < (s.peak > 18 * 60 ? 0.42 : 0.3)) add(pick(rand, HISTORY_MENU.dessert));
        if (rand() < 0.9) add(pick(rand, HISTORY_MENU.boisson));
      }
      if (!qty.size) add(pick(rand, HISTORY_MENU.plat));
      const id = `hist-${key}-${pad2(n++)}`;
      // Durée jusqu'au service (ou à l'annulation), plus longue en plein coup de feu.
      const rush = Math.abs(minutes - s.peak) < s.spread ? 8 : 0;
      const cancelled = rand() < 0.035;
      const tableNumber = tableNumbers[Math.floor(rand() * tableNumbers.length)];
      const waiterId = waiters[Math.floor(rand() * waiters.length)];
      const serviceMinutes = cancelled ? 4 : 16 + rush + rand() * 14;
      // Tirages faits avant ce filtre : les commandes d'un jour restent identiques quelle que soit l'heure.
      if (createdAt > until) continue;
      orders.push({
        id,
        tableNumber,
        waiterId,
        status: cancelled ? 'cancelled' : 'served',
        createdAt,
        updatedAt: new Date(createdAt.getTime() + serviceMinutes * 60000),
        items: [...qty].map(([menuItemId, quantity]) => ({id: `${id}-${menuItemId}`, orderId: id, menuItemId, quantity, constraints: []})),
      });
    }
  }
  return {key, orders};
}

async function seedHistory(tableNumbers) {
  const now = new Date();
  const until = new Date(now.getTime() - 20 * 60000);
  const existing = await prisma.order.findMany({where: {id: {startsWith: 'hist-'}}, select: {id: true}});
  const doneDays = new Set(existing.map((o) => o.id.slice(5, 13)));
  let created = 0;
  for (let shift = -HISTORY_DAYS; shift <= 0; shift++) {
    const day = wallDay(now, shift);
    const {key, orders} = dayOrders(day, tableNumbers, until);
    // Aujourd'hui est complété à chaque lancement (les commandes déjà là sont ignorées).
    if ((doneDays.has(key) && shift !== 0) || !orders.length) continue;
    const res = await prisma.order.createMany({data: orders.map(({items, ...o}) => o), skipDuplicates: true});
    await prisma.orderItem.createMany({data: orders.flatMap((o) => o.items), skipDuplicates: true});
    created += res.count;
  }
  return created;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
