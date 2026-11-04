import type {OrderVisual, StationVisual, TableVisual} from '../../../frontend/src/app/features/floor/floor-scene';
import type {Ticket} from '../screens/KitchenBoard';

/**
 * Restaurant de démo de la vidéo : même plan que le seed (Brasserie du
 * Marché), état de service simulé.
 */

type Layout = Pick<TableVisual, 'number' | 'capacity' | 'zone' | 'shape' | 'x' | 'z'> & {rotation?: number};

const LEVEL_OF: Record<string, string> = {
  salle: 'rdc',
  bar: 'rdc',
  banquettes: 'rdc',
  terrasse: 'rdc',
  'salle-etage': 'etage-1',
  salon: 'etage-1',
  rooftop: 'rooftop',
};

const LAYOUT: Layout[] = [
  {number: 1, capacity: 4, zone: 'salle', shape: 'round', x: -6.4, z: -2.0},
  {number: 2, capacity: 4, zone: 'salle', shape: 'round', x: -6.4, z: 1.6},
  {number: 3, capacity: 6, zone: 'salle', shape: 'rect', x: -2.6, z: -2.0},
  {number: 4, capacity: 2, zone: 'salle', shape: 'square', x: -9.4, z: -2.0},
  {number: 5, capacity: 2, zone: 'salle', shape: 'square', x: -9.4, z: 1.4},
  {number: 6, capacity: 8, zone: 'salle', shape: 'rect', x: 1.6, z: 0.0, rotation: Math.PI / 2},
  {number: 29, capacity: 4, zone: 'salle', shape: 'round', x: -2.6, z: 1.9},
  {number: 30, capacity: 2, zone: 'salle', shape: 'round', x: 5.2, z: -1.4},
  {number: 31, capacity: 4, zone: 'salle', shape: 'round', x: 5.2, z: 1.9},
  {number: 7, capacity: 2, zone: 'bar', shape: 'square', x: 6.6, z: -3.1},
  {number: 8, capacity: 2, zone: 'bar', shape: 'square', x: 8.8, z: -3.1},
  {number: 32, capacity: 4, zone: 'banquettes', shape: 'rect', x: 9.75, z: -0.9},
  {number: 33, capacity: 4, zone: 'banquettes', shape: 'rect', x: 9.75, z: 1.2},
  {number: 34, capacity: 4, zone: 'banquettes', shape: 'rect', x: 9.75, z: 3.3},
  {number: 9, capacity: 4, zone: 'terrasse', shape: 'round', x: -7.5, z: 6.4},
  {number: 10, capacity: 4, zone: 'terrasse', shape: 'round', x: -3.8, z: 6.4},
  {number: 11, capacity: 6, zone: 'terrasse', shape: 'rect', x: 6.2, z: 6.4},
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
  {number: 22, capacity: 2, zone: 'rooftop', shape: 'square', x: -8, z: -4},
  {number: 23, capacity: 2, zone: 'rooftop', shape: 'square', x: -4.5, z: -4},
  {number: 24, capacity: 4, zone: 'rooftop', shape: 'round', x: -1, z: -4},
  {number: 25, capacity: 4, zone: 'rooftop', shape: 'round', x: 3, z: -4},
  {number: 26, capacity: 6, zone: 'rooftop', shape: 'rect', x: -5, z: 2.5},
  {number: 27, capacity: 6, zone: 'rooftop', shape: 'rect', x: 2, z: 2.5},
  {number: 28, capacity: 4, zone: 'rooftop', shape: 'round', x: 7.5, z: 2.5},
];

/** Occupation au début de la séquence 3D (la table 9, libre, accueille la commande suivie). */
const START: Partial<Record<number, {status: TableVisual['status']; guests?: number}>> = {
  1: {status: 'occupied', guests: 3},
  2: {status: 'occupied', guests: 2},
  3: {status: 'occupied', guests: 5},
  4: {status: 'occupied', guests: 2},
  6: {status: 'reserved'},
  7: {status: 'occupied', guests: 2},
  10: {status: 'occupied', guests: 4},
  11: {status: 'occupied', guests: 5},
  31: {status: 'occupied', guests: 3},
  32: {status: 'occupied', guests: 4},
  34: {status: 'reserved'},
  13: {status: 'occupied', guests: 4},
  17: {status: 'occupied', guests: 6},
  20: {status: 'reserved'},
  24: {status: 'occupied', guests: 3},
  27: {status: 'reserved'},
};

export function initialTables(): TableVisual[] {
  return LAYOUT.map((l) => {
    const s = START[l.number];
    return {
      ...l,
      rotation: l.rotation ?? 0,
      level: LEVEL_OF[l.zone] ?? 'rdc',
      status: s?.status ?? 'free',
      guests: s?.guests ?? 0,
      activeOrders: 0,
      reservationTime: s?.status === 'reserved' ? new Date(2026, 10, 6, 20, 45) : null,
    };
  });
}

export function initialOrders(): OrderVisual[] {
  return [
    {id: 'o1', table: 1, status: 'in_preparation', stations: ['chaud', 'bar']},
    {id: 'o2', table: 2, status: 'in_preparation', stations: ['chaud', 'froid']},
    {id: 'o3', table: 3, status: 'served', stations: ['froid', 'bar']},
    {id: 'o4', table: 4, status: 'served', stations: ['chaud', 'patisserie']},
    {id: 'o5', table: 10, status: 'pending', stations: ['chaud', 'bar']},
    {id: 'o6', table: 11, status: 'ready', stations: ['chaud']},
    {id: 'o7', table: 32, status: 'in_preparation', stations: ['patisserie', 'bar']},
    {id: 'o8', table: 7, status: 'served', stations: ['bar']},
    {id: 'o9', table: 31, status: 'pending', stations: ['froid']},
  ];
}

export const STATIONS: StationVisual[] = [
  {id: 'chaud', name: 'Chaud', position: 0},
  {id: 'froid', name: 'Froid', position: 1},
  {id: 'patisserie', name: 'Pâtisserie', position: 2},
  {id: 'bar', name: 'Bar', position: 3},
];

// ------------------------------------------------------------ Écran cuisine

/** Ticket de la table 9 (la commande suivie tout au long de la vidéo). */
export const T9_ITEMS: Ticket['items'] = [
  {q: 2, name: 'Burger poulet', note: 'Sans oignon', station: 'Chaud'},
  {q: 1, name: 'Mini tacos', station: 'Chaud'},
  {q: 2, name: 'Limonade maison', station: 'Bar'},
];

export function kitchenTickets(): Ticket[] {
  return [
    {
      id: 't2',
      table: 2,
      code: 'B21F',
      waiter: 'Alice',
      time: '20:18',
      col: 1,
      elapsed: 9 * 60 + 20,
      warnAt: 8 * 60,
      lateAt: 15 * 60,
      items: [
        {q: 1, name: 'Entrecôte, frites maison', note: 'Saignant', station: 'Chaud'},
        {q: 1, name: 'Salade César', station: 'Froid'},
      ],
    },
    {
      id: 't13',
      table: 13,
      code: 'C07A',
      waiter: 'Bob',
      time: '20:22',
      col: 1,
      elapsed: 5 * 60 + 30,
      warnAt: 6 * 60,
      lateAt: 12 * 60,
      items: [
        {q: 2, name: "Soupe à l'oignon", station: 'Chaud'},
        {q: 2, name: 'Salade César', note: 'Sauce à part', station: 'Froid'},
      ],
    },
    {
      id: 't32',
      table: 32,
      code: 'D90E',
      waiter: 'Alice',
      time: '20:25',
      col: 0,
      elapsed: 2 * 60 + 5,
      warnAt: 3 * 60,
      lateAt: 6 * 60,
      items: [
        {q: 2, name: 'Mousse au chocolat', station: 'Pâtisserie'},
        {q: 2, name: 'Café', station: 'Bar'},
      ],
    },
    {
      id: 't17',
      table: 17,
      code: 'E33B',
      waiter: 'Bob',
      time: '20:12',
      col: 2,
      elapsed: 14 * 60,
      warnAt: 8 * 60,
      lateAt: 15 * 60,
      items: [
        {q: 4, name: 'Burger gourmet', note: '2 sans oignon', station: 'Chaud'},
        {q: 2, name: 'Tacos bœuf', station: 'Chaud'},
      ],
    },
    {
      id: 't4',
      table: 4,
      code: 'F12C',
      waiter: 'Alice',
      time: '19:58',
      col: 3,
      elapsed: 0,
      warnAt: 8 * 60,
      lateAt: 15 * 60,
      items: [
        {q: 1, name: 'Burger végétarien', station: 'Chaud'},
        {q: 2, name: 'Tarte Tatin', station: 'Pâtisserie'},
      ],
    },
  ];
}
