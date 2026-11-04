import React, {useLayoutEffect, useRef} from 'react';
import {useCurrentFrame, useVideoConfig} from 'remotion';
import {FloorScene, type OrderVisual, type TableVisual} from '../../../frontend/src/app/features/floor/floor-scene';
import {STATIONS, initialOrders, initialTables} from '../data/demo';

/**
 * La vraie salle 3D de l'app (FloorScene), pilotée image par image : la
 * simulation avance à pas fixes jusqu'au temps de l'image demandée, en
 * appliquant les événements du scénario (le rendu est donc reproductible,
 * quel que soit l'ordre dans lequel Remotion calcule les images).
 */

export type World = {
  tables: TableVisual[];
  orders: OrderVisual[];
  scene: FloorScene;
  table: (n: number, patch: Partial<TableVisual>) => void;
  order: (id: string, patch: Partial<OrderVisual> & {table?: number}) => void;
};

/** Événement du scénario, en secondes de simulation. */
export type FloorEvent = {at: number; run: (w: World) => void};

type Sim = {world: World; t: number; next: number};

const STEP = 1 / 60;
const ACTIVE = new Set(['pending', 'in_preparation', 'ready']);

export const FloorStage: React.FC<{events: FloorEvent[]; speed?: number; style?: React.CSSProperties}> = ({events, speed = 1, style}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const host = useRef<HTMLDivElement>(null);
  const sim = useRef<Sim | null>(null);
  const sorted = useRef([...events].sort((a, b) => a.at - b.at));

  useLayoutEffect(() => {
    const target = (frame / fps) * speed;
    let s = sim.current;
    if (!s || target < s.t - 1e-6) {
      s?.world.scene.dispose();
      s = {world: createWorld(host.current!, width, height), t: 0, next: 0};
      sim.current = s;
    }
    const fire = (until: number) => {
      const list = sorted.current;
      while (s!.next < list.length && list[s!.next].at <= until) list[s!.next++].run(s!.world);
    };
    while (s.t + STEP <= target + 1e-9) {
      fire(s.t);
      s.world.scene.advance(STEP);
      s.t += STEP;
    }
    fire(target);
    s.world.scene.renderFrame();
  }, [frame, fps, speed, width, height]);

  useLayoutEffect(
    () => () => {
      sim.current?.world.scene.dispose();
      sim.current = null;
    },
    [],
  );

  return <div ref={host} className="floor-host" style={{position: 'absolute', inset: 0, overflow: 'hidden', ...style}} />;
};

function createWorld(host: HTMLElement, width: number, height: number): World {
  // Taille fixe : au montage, Remotion n'a pas encore mis la composition en page.
  const scene = new FloorScene(host, {manualClock: true, reducedMotion: false, size: {width, height}, onSelect: () => {}});
  scene.setStations(STATIONS);
  scene.setLevel('rdc', 'ground');
  const world: World = {
    tables: initialTables(),
    orders: initialOrders(),
    scene,
    table: (n, patch) => {
      world.tables = world.tables.map((t) => (t.number === n ? {...t, ...patch} : t));
      push(world);
    },
    order: (id, patch) => {
      const exists = world.orders.some((o) => o.id === id);
      world.orders = exists
        ? world.orders.map((o) => (o.id === id ? {...o, ...patch} : o))
        : [...world.orders, {id, table: 0, status: 'pending', stations: [], ...patch}];
      push(world);
    },
  };
  push(world);
  return world;
}

/** Pousse l'état vers la scène, comme le composant Angular (tables puis commandes). */
function push(w: World): void {
  const visibleOrders = w.orders.filter((o) => {
    const t = w.tables.find((x) => x.number === o.table);
    // Comme ordersOfTable : une table libre ne garde que ses commandes actives.
    return t?.status === 'occupied' || ACTIVE.has(o.status);
  });
  w.scene.update(
    w.tables.map((t) => ({...t, activeOrders: visibleOrders.filter((o) => o.table === t.number && ACTIVE.has(o.status)).length})),
  );
  w.scene.setOrders(visibleOrders);
}
