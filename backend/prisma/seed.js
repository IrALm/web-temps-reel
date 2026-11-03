import {PrismaClient} from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const password = await bcrypt.hash('password123', 10);

  const [manager, waiter, cook] = await Promise.all([
    prisma.user.upsert({
      where: {id: 'seed-manager'},
      update: {},
      create: {id: 'seed-manager', name: 'Alice Manager', password, role: 'manager'},
    }),
    prisma.user.upsert({
      where: {id: 'seed-waiter'},
      update: {},
      create: {id: 'seed-waiter', name: 'Bob Waiter', password, role: 'waiter'},
    }),
    prisma.user.upsert({
      where: {id: 'seed-cook'},
      update: {},
      create: {id: 'seed-cook', name: 'Chloe Cook', password, role: 'cook'},
    }),
  ]);

  // Photos locales : servies par le nginx du frontend depuis
  // frontend/public/menu/ (chemin relatif, même origine). Photo de la
  // Salade César récupérée sur l'API publique TheMealDB (pas de résultat
  // "Caesar" exact, un plat de salade au poulet proche a été choisi).
  const menuItems = [
    {
      id: 'seed-burger',
      name: 'Burger végétarien',
      price: 12.5,
      category: 'Plats',
      imageUrl: '/menu/burger-vegetarien.jpg',
    },
    {
      id: 'seed-water',
      name: 'Eau gazeuse',
      price: 3,
      category: 'Boissons',
      imageUrl: '/menu/eau-gazeuse.webp',
    },
    {
      id: 'seed-salad',
      name: 'Salade César',
      price: 9,
      category: 'Entrées',
      imageUrl: 'https://www.themealdb.com/images/media/meals/k29viq1585565980.jpg',
    },
    {
      id: 'seed-burger-gourmet',
      name: 'Burger gourmet bacon-cheddar',
      price: 15,
      category: 'Plats',
      imageUrl: '/menu/burger-gourmet.jpg',
    },
    {
      id: 'seed-burger-poulet',
      name: 'Burger poulet',
      price: 13.5,
      category: 'Plats',
      imageUrl: '/menu/burger-poulet.jpg',
    },
    {
      id: 'seed-burger-frites',
      name: 'Burger maison & frites',
      price: 14,
      category: 'Plats',
      imageUrl: '/menu/burger-frites.jpg',
    },
    {
      id: 'seed-tacos-boeuf',
      name: 'Tacos bœuf',
      price: 11,
      category: 'Plats',
      imageUrl: '/menu/tacos-boeuf.jpg',
    },
    {
      id: 'seed-mini-tacos',
      name: 'Mini tacos',
      price: 7,
      category: 'Entrées',
      imageUrl: '/menu/mini-tacos.jpg',
    },
  ];

  await Promise.all(
    menuItems.map(({id, ...data}) =>
      prisma.menuItem.upsert({where: {id}, update: data, create: {id, ...data}}),
    ),
  );

  // Plan de salle (jumeau numérique), en mètres : la salle fait 22 m × 16 m,
  // centrée sur l'origine ; cuisine au fond (z < 0), entrée et terrasse
  // devant (z > 0), bar à droite. Les positions viennent du seed, l'état
  // (occupation, réservation) n'est jamais écrasé par un nouveau seed.
  const reservationTime = new Date();
  reservationTime.setHours(20, 30, 0, 0);
  const tables = [
    {number: 1, capacity: 4, zone: 'salle', shape: 'round', x: -6, z: -3},
    {number: 2, capacity: 4, zone: 'salle', shape: 'round', x: -2, z: -3},
    {number: 3, capacity: 6, zone: 'salle', shape: 'rect', x: 2.5, z: -3},
    {number: 4, capacity: 2, zone: 'salle', shape: 'square', x: -6, z: 0.8},
    {number: 5, capacity: 2, zone: 'salle', shape: 'square', x: -2, z: 0.8},
    {number: 6, capacity: 8, zone: 'salle', shape: 'rect', x: 2.5, z: 0.8},
    {number: 7, capacity: 2, zone: 'bar', shape: 'square', x: 8.2, z: -3.2},
    {number: 8, capacity: 2, zone: 'bar', shape: 'square', x: 8.2, z: -0.4},
    {number: 9, capacity: 4, zone: 'terrasse', shape: 'round', x: -6, z: 5.6},
    {number: 10, capacity: 4, zone: 'terrasse', shape: 'round', x: -1.5, z: 5.6},
    {number: 11, capacity: 6, zone: 'terrasse', shape: 'rect', x: 3.5, z: 5.6},
  ];
  // État de départ réaliste, appliqué seulement à la création des tables.
  const initialState = {
    1: {status: 'occupied', guests: 3, groupName: 'Famille Durand', occupiedSince: new Date(Date.now() - 35 * 60_000)},
    2: {status: 'occupied', guests: 2, occupiedSince: new Date(Date.now() - 20 * 60_000)},
    3: {status: 'occupied', guests: 5, groupName: 'Anniversaire Léa', occupiedSince: new Date(Date.now() - 50 * 60_000)},
    4: {status: 'occupied', guests: 2, occupiedSince: new Date(Date.now() - 65 * 60_000)},
    6: {status: 'reserved', reservationName: 'M. Martin', reservationTime, reservationGuests: 7},
    9: {status: 'occupied', guests: 4, groupName: 'Collègues', occupiedSince: new Date(Date.now() - 10 * 60_000)},
  };
  await Promise.all(
    tables.map(({number, ...layout}) =>
      prisma.restaurantTable.upsert({
        where: {number},
        update: layout,
        create: {number, ...layout, ...(initialState[number] ?? {})},
      }),
    ),
  );

  console.log('Seed terminé :', {
    manager: manager.id,
    waiter: waiter.id,
    cook: cook.id,
    menuItems: menuItems.length,
    tables: tables.length,
  });
  console.log('Mot de passe (en clair, dev uniquement) pour ces 3 comptes : password123');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
