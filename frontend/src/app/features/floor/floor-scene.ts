import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {CSS2DObject, CSS2DRenderer} from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type {LevelStyle, OrderStatus, TableShape, TableStatus} from '@resto/shared';
import {NavGrid} from './floor-nav';
import {type Kit, type Person, type Pose, animatePerson, createPerson} from './floor-people';

/** Ce que la scène affiche d'une table : état métier déjà calculé par le composant. */
export type TableVisual = {
  number: number;
  capacity: number;
  zone: string;
  /** Niveau de la table (rez-de-chaussée, étage…) : seule celle du niveau affiché est visible. */
  level: string;
  shape: TableShape;
  x: number;
  z: number;
  rotation: number;
  status: TableStatus;
  guests: number;
  activeOrders: number;
  reservationTime: Date | null;
};

/** Commande de l'occupation en cours d'une table, réduite à ce que la scène anime. */
export type OrderVisual = {
  id: string;
  table: number;
  status: OrderStatus;
  /** Postes qui la préparent (`''` : plat sans poste, confié au poste chaud). */
  stations: string[];
};

export type StationVisual = {id: string; name: string; position: number};

export type FloorSceneOptions = {
  onSelect: (table: number | null) => void;
  reducedMotion: boolean;
  /** Thème de l'interface au démarrage (fond et sol de la scène). */
  dark?: boolean;
  /**
   * Horloge pilotée de l'extérieur (rendu vidéo image par image) : pas de
   * boucle d'animation, le temps n'avance que par `advance()`, et la caméra
   * ne répond pas à la souris.
   */
  manualClock?: boolean;
  /** Taille fixe du rendu (vidéo) ; sinon celle de l'élément hôte, suivie au redimensionnement. */
  size?: {width: number; height: number};
};

// Mêmes repères que l'interface : libre neutre, occupée = accent, réservée = ambre.
const STATUS_COLORS: Record<TableStatus, number> = {
  free: 0x7d8798,
  occupied: 0x3563b0,
  reserved: 0xc28a2c,
};
// Surbrillance neutre : un bleu se mélangerait au bois et virerait au rose.
const SELECT_GLOW = 0x9aa6b8;
/** Fond, brouillard et sol hors salle, selon le thème de l'interface. */
const BACKDROP = {
  light: {sky: 0xeef0f4, ground: 0xe1e4ea},
  dark: {sky: 0x1b1e24, ground: 0x2a2e36},
};
const SHIRT_COLORS = [0x3e5c76, 0x8a5a83, 0xc06c3e, 0x4f7d5c, 0xa0484a, 0xd1a54a, 0x5a6b9e, 0x6d4c41];
const PANTS_COLORS = [0x2f3542, 0x4a4036, 0x2b3a55, 0x5b5348];
const SKIN_COLORS = [0xf1c9a5, 0xd9a47c, 0xa8714f, 0x7a4b31];
const HAIR_COLORS = [0x2b1d14, 0x5a3a22, 0x8a6a3a, 0x1c1c1c, 0xb9b2a6];
const FOOD_COLORS = [0xd08a3a, 0x6f9e4a, 0xb5482f, 0xe0c068, 0x8a4f2c];

/** Plan du rez-de-chaussée (mètres) — mêmes repères que le plan de salle du seed. */
const ROOM = {minX: -11, maxX: 11, minZ: -8, maxZ: 8, facadeZ: 4.6};
const DOOR = {x0: 0.5, x1: 2.3};
const DOOR_X = (DOOR.x0 + DOOR.x1) / 2;
/** Trottoir devant l'entrée : les clients arrivent et repartent par là. */
const STREET = new THREE.Vector3(DOOR_X, 0, 9.5);
const PASS = {x0: -3.7, x1: 3.3, z: -4.65, top: 1.1};
const PASS_FRONT_Z = -3.9;
const KITCHEN = {x0: -4.95, x1: 4.55, workZ: -6.3, cookZ: -7.1};
const BAR = {x0: 5.4, x1: 10.6, z: -4.6, tenderX: 6.9, tenderZ: -5.55};
/** Marge autour des obstacles : épaisseur d'un personnage. */
const PAD = 0.2;
const WAITER_SPEED = 2.3;
const GUEST_SPEED = 1.5;
const BOOTH_ZONE = 'banquettes';
const BAR_ZONE = 'bar';
const BOOTH_LENGTH = 1.25;

type SeatKind = 'chair' | 'stool' | 'booth';
const SEAT_HEIGHT: Record<SeatKind, number> = {chair: 0.46, stool: 0.8, booth: 0.47};

type Seat = {position: THREE.Vector3; facing: number};
type Target = THREE.Vector3 | (() => THREE.Vector3);
type Step =
  | {k: 'go'; to: Target; final?: Target}
  | {k: 'wait'; ms: number; pose?: Pose; face?: Target}
  | {k: 'do'; fn: () => void};

/** Personnage qui suit une liste d'étapes (marcher, attendre, agir). */
type Agent = {
  person: Person;
  speed: number;
  path: THREE.Vector3[];
  steps: Step[];
  waitUntil: number;
  pose: Pose;
  carrying: boolean;
  walkPhase: number;
  face: number | null;
  onPath?: (path: THREE.Vector3[]) => void;
};

type Guest = Agent & {seat: number; leaving: boolean};

/** Mission d'un serveur ; les étapes reçoivent le serveur qui l'exécute. */
type Job = {title: string; color: number; steps: (w: Agent) => Step[]};

type Waiter = Agent & {
  home: THREE.Vector3;
  jobs: Job[];
  busy: boolean;
  returning: boolean;
  label: CSS2DObject;
  labelEl: HTMLElement;
  route: THREE.Line;
  routeMaterial: THREE.LineDashedMaterial;
};

type TableEntry = {
  data: TableVisual;
  group: THREE.Group;
  topMaterial: THREE.MeshStandardMaterial;
  ring: THREE.Mesh;
  ringMaterial: THREE.MeshBasicMaterial;
  seats: Seat[];
  seatKind: SeatKind;
  guests: Guest[];
  /** Les plats sont sur la table (servis et pas encore débarrassés). */
  served: boolean;
  dishes: THREE.Group;
  label: CSS2DObject;
  labelEl: HTMLElement;
  height: number;
  /** Encombrement du plateau (rayon pour une table ronde, longueur × profondeur sinon). */
  radius: number;
  length: number;
  depth: number;
};

type OrderRecord = {
  data: OrderVisual;
  /** Ticket accroché au rail (masqué tant que le serveur ne l'a pas apporté). */
  ticketShown: boolean;
  ticket: THREE.Mesh | null;
  plate: THREE.Group | null;
  readyAt: number;
};

type StationKind = 'hot' | 'cold' | 'pastry' | 'bar';

type StationRig = {
  id: string;
  name: string;
  kind: StationKind;
  group: THREE.Group;
  /** D'où part l'assiette quand elle glisse vers la passe. */
  origin: THREE.Vector3;
  active: number;
  labelEl: HTMLElement;
  tick: (t: number) => void;
};

/**
 * Jumeau numérique du restaurant : rendu Three.js (WebGL) + étiquettes HTML
 * (CSS2DRenderer). Classe indépendante d'Angular : le composant lui donne
 * l'état des tables, des commandes et des postes ; la scène compare chaque
 * nouvel état au précédent et joue les interactions (clients qui entrent et
 * repartent, serveur qui prend la commande, cuisiniers à leur poste, plat
 * prêt sur la passe, service à table, débarrassage). Aucune règle métier ici.
 */
export class FloorScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly labelRenderer: CSS2DRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly clock = new THREE.Clock();
  /** Temps de la simulation (ms) : avance avec les images, réelles ou pilotées. */
  private simMs = 0;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly resizeObserver: ResizeObserver;
  private readonly tables = new Map<number, TableEntry>();
  private readonly groundMaterial = new THREE.MeshStandardMaterial({color: BACKDROP.light.ground, roughness: 1});
  /** Décor par style de niveau (le rez-de-chaussée est construit d'emblée, les autres à la demande). */
  private readonly decor = new Map<string, THREE.Group>();
  private level: string | null = null;
  private levelStyle: LevelStyle = 'ground';
  private readonly geometries = new Map<string, THREE.BufferGeometry>();
  private readonly materials = new Map<string, THREE.Material>();
  private readonly kit: Kit;
  private selected: number | null = null;
  private hovered: number | null = null;
  private pointerDown: {x: number; y: number} | null = null;
  private cameraTween: {
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    start: number;
    duration: number;
  } | null = null;

  // Circulation et personnel.
  private readonly nav = new NavGrid(ROOM.minX - 0.6, ROOM.minZ - 0.4, ROOM.maxX + 0.6, ROOM.maxZ + 2.4);
  private navDirty = true;
  private readonly staticBlocks: ((g: NavGrid) => void)[] = [];
  private readonly staff = new THREE.Group();
  private readonly waiters: Waiter[] = [];

  // Cuisine : postes, rail à tickets, passe.
  private stations: StationRig[] = [];
  private stationKey = '';
  private readonly orders = new Map<string, OrderRecord>();
  private readonly passGroup = new THREE.Group();
  private readonly ticketGroup = new THREE.Group();
  private readonly passLight = new THREE.PointLight(0xffa04a, 0, 5, 2);
  private readonly lampMaterial = new THREE.MeshStandardMaterial({
    color: 0x2b2522,
    emissive: 0xff9a4a,
    emissiveIntensity: 0.15,
    roughness: 0.5,
  });

  /** Le premier état reçu s'affiche tel quel ; seuls les changements suivants sont animés. */
  private tablesPrimed = false;
  private ordersPrimed = false;

  constructor(
    private readonly host: HTMLElement,
    private readonly options: FloorSceneOptions,
  ) {
    const {width, height} = options.size ?? {width: host.clientWidth, height: host.clientHeight};
    const small = width < 700;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: options.manualClock ?? false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.5 : 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.className = 'floor-canvas';
    host.appendChild(this.renderer.domElement);

    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.setSize(width, height);
    this.labelRenderer.domElement.className = 'floor-labels';
    host.appendChild(this.labelRenderer.domElement);

    this.scene.background = new THREE.Color(BACKDROP.light.sky);
    this.scene.fog = new THREE.Fog(BACKDROP.light.sky, 45, 85);
    this.setTheme(options.dark ?? false);

    this.kit = {
      geometry: (key, create) => this.geometry(key, create),
      color: (hex, roughness = 0.75, metalness = 0) =>
        this.material(
          `c-${hex}-${roughness}-${metalness}`,
          () => new THREE.MeshStandardMaterial({color: hex, roughness, metalness}),
        ),
    };

    this.camera = new THREE.PerspectiveCamera(40, width / Math.max(1, height), 0.1, 220);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 50;
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.screenSpacePanning = false;
    this.controls.addEventListener('change', () => this.clampTarget());
    this.controls.addEventListener('start', () => (this.cameraTween = null));
    this.resetView(true);

    this.buildLights(small);
    const ground = this.collect(() => this.buildRoom());
    ground.add(this.passGroup, this.ticketGroup);
    this.decor.set('ground', ground);
    this.scene.add(this.staff);
    this.buildWaiters();

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerleave', this.onPointerLeave);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);

    if (options.manualClock) {
      this.controls.enabled = false;
    } else {
      this.renderer.setAnimationLoop(() => this.tick());
    }
  }

  /** Horloge pilotée : fait avancer la simulation de `seconds` (sans dessiner). */
  advance(seconds: number): void {
    this.step(seconds);
  }

  /** Horloge pilotée : dessine l'image courante. */
  renderFrame(): void {
    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  }

  /** Place la caméra (position, point visé), en `durationMs` ou d'un coup. */
  setView(position: [number, number, number], target: [number, number, number], durationMs = 0): void {
    const pos = new THREE.Vector3(...position);
    const tgt = new THREE.Vector3(...target);
    if (durationMs <= 0) {
      this.flyTo(pos, tgt, true);
      return;
    }
    this.cameraTween = {
      fromPos: this.camera.position.clone(),
      toPos: pos,
      fromTarget: this.controls.target.clone(),
      toTarget: tgt,
      start: this.simMs,
      duration: durationMs,
    };
  }

  // ------------------------------------------------------------ API publique

  /** Synchronise la scène avec l'état des tables (création, couleurs, arrivées et départs des clients). */
  update(tables: TableVisual[]): void {
    const initial = !this.tablesPrimed;
    for (const data of tables) {
      let entry = this.tables.get(data.number);
      if (entry && layoutChanged(entry.data, data)) {
        this.removeTable(entry);
        entry = undefined;
      }
      if (!entry) {
        entry = this.createTable(data);
        this.navDirty = true;
      }
      const previous = entry.data;
      entry.data = data;
      entry.group.visible = this.level === null || data.level === this.level;
      this.refreshTable(entry, previous, !initial && this.canAnimate(entry));
    }
    if (tables.length > 0) this.tablesPrimed = true;
  }

  /**
   * Synchronise les commandes : tickets au rail, travail des postes, assiettes
   * sur la passe ; les transitions déclenchent les trajets des serveurs.
   */
  setOrders(orders: OrderVisual[]): void {
    const initial = !this.ordersPrimed;
    this.ordersPrimed = true;
    const seen = new Set<string>();
    for (const o of orders) {
      seen.add(o.id);
      const entry = this.tables.get(o.table);
      const animate = !initial && !!entry && this.canAnimate(entry);
      let rec = this.orders.get(o.id);
      if (!rec) {
        rec = {data: o, ticketShown: true, ticket: null, plate: null, readyAt: this.simMs};
        this.orders.set(o.id, rec);
        if (o.status === 'pending' && animate && entry) {
          rec.ticketShown = false;
          this.jobTakeOrder(rec, entry);
        } else if (o.status === 'ready') {
          this.putOnPass(rec, false);
        } else if (o.status === 'served' && entry) {
          this.setServed(entry, true);
        }
        continue;
      }
      const previous = rec.data.status;
      rec.data = o;
      if (previous === o.status) continue;
      if (o.status === 'ready') {
        rec.readyAt = this.simMs;
        this.putOnPass(rec, animate && previous !== 'served');
      } else if (o.status === 'served') {
        if (animate && entry && rec.plate) {
          this.jobDeliver(rec, entry);
        } else {
          this.removePlate(rec);
          if (entry) this.setServed(entry, true);
        }
      } else if (o.status === 'cancelled') {
        this.removePlate(rec);
      }
    }
    for (const [id, rec] of this.orders) {
      if (!seen.has(id)) {
        this.removePlate(rec);
        this.removeTicket(rec);
        this.orders.delete(id);
      }
    }
    this.layoutTickets();
    this.layoutPass();
    this.recountStations();
  }

  /** Postes de cuisine configurés : un cuisinier (ou le barman) et son équipement par poste. */
  setStations(stations: StationVisual[]): void {
    const sorted = [...stations].sort((a, b) => a.position - b.position);
    const key = sorted.map((s) => `${s.id}:${s.name}`).join('|');
    if (key === this.stationKey) return;
    this.stationKey = key;
    for (const rig of this.stations) detach(rig.group);
    this.stations = [];
    const ground = this.decor.get('ground')!;

    let barUsed = false;
    const kitchen: {s: StationVisual; kind: StationKind}[] = [];
    for (const s of sorted) {
      const kind = stationKind(s);
      if (kind === 'bar' && !barUsed) {
        barUsed = true;
        const rig = this.buildBarStation(s);
        ground.add(rig.group);
        this.stations.push(rig);
      } else {
        kitchen.push({s, kind: kind === 'bar' ? 'cold' : kind});
      }
    }
    const width = (KITCHEN.x1 - KITCHEN.x0) / Math.max(1, kitchen.length);
    kitchen.forEach(({s, kind}, i) => {
      const rig = this.buildKitchenStation(s, kind, KITCHEN.x0 + width * (i + 0.5), width);
      ground.add(rig.group);
      this.stations.push(rig);
    });
    this.recountStations();
  }

  /**
   * Affiche un seul niveau : ses tables et le décor de son style (cuisine et
   * bar au rez-de-chaussée, salle intérieure, toit-terrasse). Le personnel
   * animé travaille au rez-de-chaussée, où se trouvent la cuisine et la passe.
   */
  setLevel(level: string, style: LevelStyle): void {
    this.level = level;
    this.levelStyle = style;
    if (!this.decor.has(style))
      this.decor.set(
        style,
        this.collect(() => this.buildUpperRoom(style)),
      );
    for (const [key, group] of this.decor) group.visible = key === style;
    this.staff.visible = style === 'ground';
    for (const entry of this.tables.values()) entry.group.visible = entry.data.level === level;
    if (this.selected !== null && this.tables.get(this.selected)?.data.level !== level) this.select(null);
    this.navDirty = true;
    this.resetView();
  }

  /** Met une table en surbrillance et y amène la caméra (`null` : désélection). */
  select(table: number | null): void {
    this.selected = table;
    for (const entry of this.tables.values()) {
      this.refreshHighlight(entry);
    }
    const entry = table !== null ? this.tables.get(table) : undefined;
    if (entry) {
      const target = new THREE.Vector3(entry.data.x, 0.4, entry.data.z);
      const offset = this.camera.position.clone().sub(this.controls.target).setLength(10);
      offset.y = Math.max(offset.y, 6.5);
      this.flyTo(target.clone().add(offset), target);
    }
  }

  /** Vue d'ensemble : tout le niveau tient dans le cadre, vu de haut comme une maquette. */
  resetView(immediate = false): void {
    const target = new THREE.Vector3(0, 0, -0.6);
    const tanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const tanH = tanV * this.camera.aspect;
    const distance = THREE.MathUtils.clamp(Math.max(12.4 / tanH, 9.4 / tanV), 14, 48);
    const dir = new THREE.Vector3(-0.06, 0.84, 0.54).normalize();
    this.flyTo(target.clone().add(dir.multiplyScalar(distance)), target, immediate);
  }

  /** Cadre serré sur une zone (salle, terrasse, bar…) ; `null` : vue d'ensemble. */
  focusZone(zone: string | null): void {
    const inZone = [...this.tables.values()].filter((t) => t.data.zone === zone && t.group.visible);
    if (zone === null || inZone.length === 0) {
      this.resetView();
      return;
    }
    const box = new THREE.Box3();
    for (const t of inZone) box.expandByPoint(new THREE.Vector3(t.data.x, 0, t.data.z));
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    // Distance qui fait tenir la zone dans le champ, avec une marge pour les chaises.
    const extent = Math.max(size.x / this.camera.aspect, size.z, 2) + 3;
    const distance = THREE.MathUtils.clamp(extent * 1.15, this.controls.minDistance, 22);
    const offset = new THREE.Vector3(0, 0.82, 0.58).normalize().multiplyScalar(distance);
    this.flyTo(center.clone().add(offset), center);
  }

  /** Accorde le décor (fond, brouillard, sol extérieur) au thème clair ou sombre. */
  setTheme(dark: boolean): void {
    const c = dark ? BACKDROP.dark : BACKDROP.light;
    (this.scene.background as THREE.Color).setHex(c.sky);
    this.scene.fog?.color.setHex(c.sky);
    this.groundMaterial.color.setHex(c.ground);
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('pointerleave', this.onPointerLeave);
    this.controls.dispose();
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh || obj instanceof THREE.Line) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          for (const value of Object.values(m)) {
            if (value instanceof THREE.Texture) value.dispose();
          }
          m.dispose();
        }
      }
    });
    this.renderer.dispose();
    canvas.remove();
    this.labelRenderer.domElement.remove();
  }

  // ------------------------------------------------------------ Boucle

  private tick(): void {
    this.step(Math.min(this.clock.getDelta(), 0.1));
    this.renderFrame();
  }

  private step(dt: number): void {
    this.simMs += dt * 1000;
    const t = this.simMs / 1000;
    const now = this.simMs;

    if (this.cameraTween) {
      const k = Math.min(1, (now - this.cameraTween.start) / this.cameraTween.duration);
      const e = 1 - Math.pow(1 - k, 3);
      this.camera.position.lerpVectors(this.cameraTween.fromPos, this.cameraTween.toPos, e);
      this.controls.target.lerpVectors(this.cameraTween.fromTarget, this.cameraTween.toTarget, e);
      if (k >= 1) this.cameraTween = null;
    }
    this.controls.update();

    for (const entry of this.tables.values()) {
      for (const guest of entry.guests) {
        guest.person.root.visible = entry.group.visible;
        if (guest.pose === 'sit' || guest.pose === 'eat') guest.pose = entry.served ? 'eat' : 'sit';
        this.stepAgent(guest, dt, now, t);
      }
      if (entry.data.number === this.selected) {
        const pulse = 1 + Math.sin(t * 4) * 0.06;
        entry.ring.scale.set(pulse, pulse, 1);
        entry.ringMaterial.opacity = 0.75 + Math.sin(t * 4) * 0.2;
      }
    }

    for (const waiter of this.waiters) {
      if (!waiter.path.length && !waiter.steps.length && now >= waiter.waitUntil && waiter.jobs.length) {
        this.startJob(waiter);
      } else if (waiter.returning && waiter.jobs.length) {
        // Rappelé en chemin vers son poste : il repart aussitôt.
        waiter.path = [];
        waiter.steps = [];
        this.startJob(waiter);
      }
      this.stepAgent(waiter, dt, now, t);
    }

    if (this.staff.visible) {
      for (const rig of this.stations) rig.tick(this.options.reducedMotion ? 0 : t);
      this.animatePass(dt, t);
    }
  }

  /** Fait avancer un personnage : marche le long du chemin, attente, actions. */
  private stepAgent(a: Agent, dt: number, now: number, t: number): void {
    const root = a.person.root;
    if (a.path.length) {
      const next = a.path[0];
      const dx = next.x - root.position.x;
      const dz = next.z - root.position.z;
      const dist = Math.hypot(dx, dz);
      const step = a.speed * dt;
      if (dist <= step) {
        root.position.x = next.x;
        root.position.z = next.z;
        a.path.shift();
      } else {
        root.position.x += (dx / dist) * step;
        root.position.z += (dz / dist) * step;
      }
      if (dist > 0.01) root.rotation.y += shortestAngle(root.rotation.y, Math.atan2(dx, dz)) * Math.min(1, dt * 10);
      a.walkPhase += dt * a.speed * 4.6;
    } else if (now >= a.waitUntil) {
      let step: Step | undefined;
      while ((step = a.steps.shift())) {
        if (step.k === 'do') {
          step.fn();
          continue;
        }
        if (step.k === 'wait') {
          a.waitUntil = now + step.ms;
          if (step.pose) a.pose = step.pose;
          if (step.face) {
            const at = resolve(step.face);
            a.face = Math.atan2(at.x - root.position.x, at.z - root.position.z);
          }
          break;
        }
        a.face = null;
        const path = this.navGrid().findPath(root.position, resolve(step.to));
        if (step.final) path.push(resolve(step.final).clone().setY(0));
        a.path = path;
        a.onPath?.(path);
        break;
      }
    }
    const walking = a.path.length > 0;
    if (!walking && a.face !== null) {
      root.rotation.y += shortestAngle(root.rotation.y, a.face) * Math.min(1, dt * 8);
    }
    animatePerson(a.person, a.pose, walking, a.carrying, this.options.reducedMotion ? 0 : t, a.walkPhase);
  }

  /** Les animations ne se jouent qu'au rez-de-chaussée affiché (là où sont la porte et la cuisine). */
  private canAnimate(entry: TableEntry): boolean {
    return (
      !this.options.reducedMotion &&
      this.levelStyle === 'ground' &&
      (this.level === null || entry.data.level === this.level)
    );
  }

  // ------------------------------------------------------------ Serveurs

  private buildWaiters(): void {
    const homes = [
      new THREE.Vector3(-4.3, 0, -3.75),
      new THREE.Vector3(3.95, 0, -3.75),
      new THREE.Vector3(-0.2, 0, -3.6),
    ];
    homes.forEach((home, i) => {
      const person = createPerson(
        this.kit,
        {
          top: 0xf7f4ef,
          bottom: 0x2b2522,
          skin: SKIN_COLORS[(i + 1) % SKIN_COLORS.length],
          hair: HAIR_COLORS[i],
          apron: 0x2b2522,
        },
        i * 1.7,
      );
      person.root.position.copy(home);
      this.staff.add(person.root);

      const labelEl = document.createElement('div');
      labelEl.className = 'actor-label';
      const label = new CSS2DObject(labelEl);
      label.position.set(0, 2.3, 0);
      label.visible = false;
      person.root.add(label);

      const routeMaterial = new THREE.LineDashedMaterial({
        color: 0x3563b0,
        dashSize: 0.25,
        gapSize: 0.18,
        transparent: true,
        opacity: 0.85,
      });
      const route = new THREE.Line(new THREE.BufferGeometry(), routeMaterial);
      route.visible = false;
      route.frustumCulled = false;
      this.staff.add(route);

      const waiter: Waiter = {
        person,
        speed: WAITER_SPEED,
        path: [],
        steps: [],
        waitUntil: 0,
        pose: 'stand',
        carrying: false,
        walkPhase: i,
        face: 0,
        home: home.clone(),
        jobs: [],
        busy: false,
        returning: false,
        label,
        labelEl,
        route,
        routeMaterial,
      };
      // Le trajet en cours est tracé au sol (pointillés) pendant une mission.
      waiter.onPath = (path) => {
        if (!waiter.busy || waiter.returning) return;
        const points = [person.root.position.clone(), ...path].map((p) => new THREE.Vector3(p.x, 0.03, p.z));
        route.geometry.dispose();
        route.geometry = new THREE.BufferGeometry().setFromPoints(points);
        route.computeLineDistances();
        route.visible = true;
      };
      this.waiters.push(waiter);
    });
  }

  /** Confie une mission au serveur libre le plus proche (sinon à celui qui en a le moins). */
  private assign(job: Job, near: THREE.Vector3): void {
    const free = this.waiters.filter((w) => !w.busy || (w.returning && !w.jobs.length));
    const pool = free.length ? free : this.waiters;
    const waiter = pool.reduce((best, w) => {
      const score = w.jobs.length * 100 + w.person.root.position.distanceTo(near);
      const bestScore = best.jobs.length * 100 + best.person.root.position.distanceTo(near);
      return score < bestScore ? w : best;
    });
    waiter.jobs.push(job);
  }

  private startJob(w: Waiter): void {
    const job = w.jobs.shift()!;
    w.busy = true;
    w.returning = false;
    w.labelEl.textContent = job.title;
    w.label.visible = true;
    w.routeMaterial.color.setHex(job.color);
    w.steps = [
      ...job.steps(w),
      {
        k: 'do',
        fn: () => {
          if (w.jobs.length) return;
          // Plus rien à faire : retour au poste près de la passe.
          w.returning = true;
          w.route.visible = false;
          w.label.visible = false;
          w.steps.push(
            {k: 'go', to: w.home},
            {k: 'wait', ms: 0, pose: 'stand', face: w.home.clone().add(new THREE.Vector3(0, 0, 1))},
            {
              k: 'do',
              fn: () => {
                w.busy = false;
                w.returning = false;
              },
            },
          );
        },
      },
    ];
  }

  /** Nouvelle commande : le serveur va à la table, note, puis accroche le ticket au rail. */
  private jobTakeOrder(rec: OrderRecord, entry: TableEntry): void {
    const table = () => new THREE.Vector3(entry.data.x, 0, entry.data.z);
    const rail = () => new THREE.Vector3(this.ticketSlotX(rec), 0, PASS_FRONT_Z);
    this.assign(
      {
        title: `Prise de commande · T${entry.data.number}`,
        color: 0x3563b0,
        steps: () => [
          {k: 'go', to: table},
          {k: 'wait', ms: 2800, pose: 'notepad', face: table},
          {k: 'go', to: rail},
          {k: 'wait', ms: 600, pose: 'serve', face: () => rail().setZ(PASS.z)},
          {
            k: 'do',
            fn: () => {
              rec.ticketShown = true;
              this.layoutTickets();
            },
          },
        ],
      },
      table(),
    );
  }

  /** Commande servie : le serveur prend l'assiette sur la passe et l'apporte à table. */
  private jobDeliver(rec: OrderRecord, entry: TableEntry): void {
    const table = () => new THREE.Vector3(entry.data.x, 0, entry.data.z);
    const pickup = () => {
      const p = rec.plate?.userData['target'] as THREE.Vector3 | undefined;
      return new THREE.Vector3(p?.x ?? 0, 0, PASS_FRONT_Z);
    };
    const job: Job = {
      title: `Service · T${entry.data.number}`,
      color: 0x2f8a57,
      steps: (waiter) => [
        {k: 'go', to: pickup},
        {k: 'wait', ms: 500, pose: 'serve', face: () => pickup().setZ(PASS.z)},
        {
          k: 'do',
          fn: () => {
            this.removePlate(rec);
            this.layoutPass();
            waiter.carrying = true;
          },
        },
        {k: 'go', to: table},
        {k: 'wait', ms: 1300, pose: 'serve', face: table},
        {
          k: 'do',
          fn: () => {
            waiter.carrying = false;
            this.setServed(entry, true);
          },
        },
      ],
    };
    this.assign(job, pickup());
  }

  /** Table libérée avec des plats dessus : un serveur débarrasse et rapporte la vaisselle. */
  private jobClear(entry: TableEntry): void {
    const table = () => new THREE.Vector3(entry.data.x, 0, entry.data.z);
    const drop = new THREE.Vector3(PASS.x0 + 0.3, 0, PASS_FRONT_Z);
    const job: Job = {
      title: `Débarrassage · T${entry.data.number}`,
      color: 0x7d8798,
      steps: (waiter) => [
        {k: 'go', to: table},
        {k: 'wait', ms: 1300, pose: 'serve', face: table},
        {
          k: 'do',
          fn: () => {
            this.setServed(entry, false);
            waiter.carrying = true;
          },
        },
        {k: 'go', to: drop},
        {k: 'wait', ms: 500, pose: 'serve', face: drop.clone().setZ(PASS.z)},
        {
          k: 'do',
          fn: () => {
            waiter.carrying = false;
          },
        },
      ],
    };
    this.assign(job, table());
  }

  // ------------------------------------------------------------ Clients

  /** Place libre la plus basse (les clients qui partent libèrent la leur aussitôt). */
  private freeSeat(entry: TableEntry): number {
    const taken = new Set(entry.guests.filter((g) => !g.leaving).map((g) => g.seat));
    for (let i = 0; i < entry.seats.length; i++) if (!taken.has(i)) return i;
    return -1;
  }

  private seatWorld(entry: TableEntry, index: number): {position: THREE.Vector3; facing: number} {
    entry.group.updateMatrixWorld(true);
    const seat = entry.seats[index];
    return {
      position: seat.position.clone().applyMatrix4(entry.group.matrixWorld),
      facing: seat.facing + entry.group.rotation.y,
    };
  }

  private addGuest(entry: TableEntry, order: number, animate: boolean): void {
    const seatIndex = this.freeSeat(entry);
    if (seatIndex < 0) return;
    const seed = entry.data.number * 7 + seatIndex * 3 + entry.guests.length;
    const person = createPerson(
      this.kit,
      {
        top: SHIRT_COLORS[seed % SHIRT_COLORS.length],
        bottom: PANTS_COLORS[seed % PANTS_COLORS.length],
        skin: SKIN_COLORS[(seed >> 1) % SKIN_COLORS.length],
        hair: HAIR_COLORS[seed % HAIR_COLORS.length],
      },
      seed,
    );
    person.root.traverse((o) => (o.userData['table'] = entry.data.number));
    this.scene.add(person.root);
    const guest: Guest = {
      person,
      speed: GUEST_SPEED,
      path: [],
      steps: [],
      waitUntil: 0,
      pose: 'stand',
      carrying: false,
      walkPhase: seed,
      face: null,
      seat: seatIndex,
      leaving: false,
    };
    entry.guests.push(guest);
    const {position, facing} = this.seatWorld(entry, seatIndex);
    const outward = new THREE.Vector3(Math.sin(facing), 0, Math.cos(facing));
    const sit = () => {
      // Assis face à la table, légèrement vers le dossier.
      const p = this.seatWorld(entry, guest.seat);
      const out = new THREE.Vector3(Math.sin(p.facing), 0, Math.cos(p.facing));
      person.root.position.copy(p.position).addScaledVector(out, 0.05);
      person.root.position.y = SEAT_HEIGHT[entry.seatKind] + 0.05 - 0.82;
      person.root.rotation.y = p.facing + Math.PI;
      guest.face = person.root.rotation.y;
      guest.pose = entry.served ? 'eat' : 'sit';
    };
    if (!animate) {
      sit();
      return;
    }
    // Arrivée par la rue et la porte d'entrée, en file (un léger décalage par personne).
    person.root.position.set(STREET.x + (order % 2 ? 0.35 : -0.35), 0, STREET.z + order * 0.6);
    person.root.rotation.y = Math.PI;
    guest.steps = [
      {k: 'wait', ms: order * 450},
      {k: 'go', to: position.clone().addScaledVector(outward, 0.55), final: position},
      {k: 'do', fn: sit},
    ];
  }

  private removeGuest(entry: TableEntry, guest: Guest, order: number, animate: boolean): void {
    guest.leaving = true;
    guest.seat = -1;
    const remove = () => {
      guest.person.root.removeFromParent();
      entry.guests = entry.guests.filter((g) => g !== guest);
    };
    if (!animate) {
      remove();
      return;
    }
    guest.path = [];
    guest.steps = [
      {k: 'wait', ms: 200 + order * 450},
      {
        k: 'do',
        fn: () => {
          // Il se lève, puis sort par la porte.
          guest.person.root.position.y = 0;
          guest.pose = 'stand';
        },
      },
      {k: 'go', to: STREET},
      {k: 'do', fn: remove},
    ];
  }

  // ------------------------------------------------------------ Interaction

  private readonly onPointerDown = (e: PointerEvent) => {
    this.pointerDown = {x: e.clientX, y: e.clientY};
  };

  private readonly onPointerUp = (e: PointerEvent) => {
    const start = this.pointerDown;
    this.pointerDown = null;
    // Un glisser (rotation de la caméra) n'est pas un clic.
    if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) {
      return;
    }
    this.options.onSelect(this.pick(e));
  };

  private readonly onPointerMove = (e: PointerEvent) => {
    if (this.pointerDown) return;
    const table = this.pick(e);
    if (table !== this.hovered) {
      const previous = this.hovered;
      this.hovered = table;
      for (const n of [previous, table]) {
        const entry = n !== null ? this.tables.get(n) : undefined;
        if (entry) this.refreshHighlight(entry);
      }
      this.renderer.domElement.style.cursor = table !== null ? 'pointer' : 'grab';
    }
  };

  private readonly onPointerLeave = () => {
    const entry = this.hovered !== null ? this.tables.get(this.hovered) : undefined;
    this.hovered = null;
    if (entry) this.refreshHighlight(entry);
  };

  /** Numéro de la table sous le pointeur (plateau, chaises, convives ou anneau). */
  private pick(e: PointerEvent): number | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const objects: THREE.Object3D[] = [];
    for (const t of this.tables.values()) {
      if (!t.group.visible) continue;
      objects.push(t.group);
      for (const g of t.guests) objects.push(g.person.root);
    }
    const hit = this.raycaster.intersectObjects(objects, true)[0];
    let obj: THREE.Object3D | null = hit?.object ?? null;
    while (obj && obj.userData['table'] === undefined) obj = obj.parent;
    return obj ? (obj.userData['table'] as number) : null;
  }

  private flyTo(position: THREE.Vector3, target: THREE.Vector3, immediate = false): void {
    if (immediate || this.options.reducedMotion) {
      this.cameraTween = null;
      this.camera.position.copy(position);
      this.controls.target.copy(target);
      this.controls.update();
      return;
    }
    this.cameraTween = {
      fromPos: this.camera.position.clone(),
      toPos: position,
      fromTarget: this.controls.target.clone(),
      toTarget: target,
      start: this.simMs,
      duration: 750,
    };
  }

  /** La caméra ne peut pas « sortir » du restaurant en se déplaçant. */
  private clampTarget(): void {
    const t = this.controls.target;
    t.x = THREE.MathUtils.clamp(t.x, ROOM.minX, ROOM.maxX);
    t.z = THREE.MathUtils.clamp(t.z, ROOM.minZ, ROOM.maxZ);
    t.y = THREE.MathUtils.clamp(t.y, 0, 2);
  }

  private resize(): void {
    if (this.options.size) return;
    const {clientWidth: width, clientHeight: height} = this.host;
    if (!width || !height) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.labelRenderer.setSize(width, height);
  }

  // ------------------------------------------------------------ Circulation

  /** Grille reconstruite quand le plan change (niveau, tables) : décor fixe + tables visibles. */
  private navGrid(): NavGrid {
    if (!this.navDirty) return this.nav;
    this.navDirty = false;
    this.nav.clear();
    if (this.levelStyle === 'ground') for (const block of this.staticBlocks) block(this.nav);
    for (const entry of this.tables.values()) {
      if (!entry.group.visible) continue;
      const {x, z, rotation} = entry.data;
      if (entry.seatKind === 'booth') {
        this.nav.blockRect(x, z, BOOTH_LENGTH + 0.15, 2.15, rotation, PAD);
        continue;
      }
      if (entry.data.shape === 'round') this.nav.blockCircle(x, z, entry.radius + PAD);
      else this.nav.blockRect(x, z, entry.length, entry.depth, rotation, PAD);
      for (let i = 0; i < entry.seats.length; i++) {
        const p = this.seatWorld(entry, i).position;
        this.nav.blockCircle(p.x, p.z, 0.24 + PAD * 0.6);
      }
    }
    return this.nav;
  }

  // ------------------------------------------------------------ Tables

  private createTable(data: TableVisual): TableEntry {
    const group = new THREE.Group();
    group.position.set(data.x, 0, data.z);
    group.rotation.y = data.rotation;
    group.userData['table'] = data.number;
    const seatKind: SeatKind = data.zone === BOOTH_ZONE ? 'booth' : data.zone === BAR_ZONE ? 'stool' : 'chair';
    const height = seatKind === 'stool' ? 1.05 : 0.76;

    const topMaterial = new THREE.MeshStandardMaterial({color: 0xb98557, roughness: 0.55, metalness: 0.02});
    const legMaterial = this.material(
      'leg',
      () => new THREE.MeshStandardMaterial({color: 0x3b2f2a, roughness: 0.6, metalness: 0.3}),
    );
    let radius = 0;
    let length = 0;
    let depth = 0;
    let seats: Seat[];

    if (seatKind === 'booth') {
      // Banquette en vis-à-vis contre le mur : table, assise et dossier de chaque côté.
      length = BOOTH_LENGTH;
      depth = 0.8;
      const top = new THREE.Mesh(
        this.geometry('booth-top', () => new THREE.BoxGeometry(length, 0.05, depth)),
        topMaterial,
      );
      top.position.y = height;
      const leg = new THREE.Mesh(
        this.geometry('booth-leg', () => new THREE.CylinderGeometry(0.06, 0.06, height, 12)),
        legMaterial,
      );
      leg.position.y = height / 2;
      group.add(top, leg);
      const sofa = this.material('sofa', () => new THREE.MeshStandardMaterial({color: 0x3f5a4a, roughness: 0.85}));
      const frame = this.material(
        'sofa-frame',
        () => new THREE.MeshStandardMaterial({color: 0x5a3826, roughness: 0.6}),
      );
      for (const side of [-1, 1]) {
        const base = new THREE.Mesh(
          this.geometry('booth-base', () => new THREE.BoxGeometry(length + 0.15, 0.3, 0.52)),
          frame,
        );
        base.position.set(0, 0.15, side * 0.68);
        const seat = new THREE.Mesh(
          this.geometry('booth-seat', () => new THREE.BoxGeometry(length + 0.15, 0.14, 0.5)),
          sofa,
        );
        seat.position.set(0, 0.37, side * 0.68);
        const back = new THREE.Mesh(
          this.geometry('booth-back', () => new THREE.BoxGeometry(length + 0.15, 0.72, 0.14)),
          sofa,
        );
        back.position.set(0, 0.72, side * 1.0);
        group.add(base, seat, back);
      }
      seats = [];
      const perSide = Math.ceil(data.capacity / 2);
      for (let i = 0; i < data.capacity; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const j = Math.floor(i / 2);
        const x = -length / 2 + (length * (j + 0.5)) / perSide;
        seats.push({position: new THREE.Vector3(x, 0, side * 0.62), facing: Math.atan2(0, side)});
      }
    } else {
      if (data.shape === 'round') {
        radius = data.capacity <= 2 ? 0.42 : data.capacity <= 4 ? 0.62 : 0.82;
        length = depth = radius * 2;
        const top = new THREE.Mesh(
          this.geometry(`round-top-${radius}`, () => new THREE.CylinderGeometry(radius, radius, 0.05, 40)),
          topMaterial,
        );
        top.position.y = height;
        const leg = new THREE.Mesh(
          this.geometry(`round-leg-${height}`, () => new THREE.CylinderGeometry(0.05, 0.05, height, 12)),
          legMaterial,
        );
        leg.position.y = height / 2;
        const foot = new THREE.Mesh(
          this.geometry('round-foot', () => new THREE.CylinderGeometry(0.28, 0.32, 0.03, 24)),
          legMaterial,
        );
        foot.position.y = 0.015;
        group.add(top, leg, foot);
      } else {
        length = data.shape === 'square' ? 0.8 : 0.65 * Math.ceil(data.capacity / 2) + 0.3;
        depth = data.shape === 'square' ? 0.8 : 0.9;
        radius = Math.max(length, depth) / 2;
        const top = new THREE.Mesh(
          this.geometry(`box-top-${length}-${depth}`, () => new THREE.BoxGeometry(length, 0.05, depth)),
          topMaterial,
        );
        top.position.y = height;
        group.add(top);
        const legGeometry = this.geometry(`box-leg-${height}`, () => new THREE.BoxGeometry(0.05, height, 0.05));
        for (const [sx, sz] of [
          [1, 1],
          [1, -1],
          [-1, 1],
          [-1, -1],
        ]) {
          const leg = new THREE.Mesh(legGeometry, legMaterial);
          leg.position.set(sx * (length / 2 - 0.08), height / 2, sz * (depth / 2 - 0.08));
          group.add(leg);
        }
      }
      seats = computeSeats(data, radius);
      for (const seat of seats) {
        const chair = seatKind === 'stool' ? this.createStool() : this.createChair();
        chair.position.copy(seat.position);
        chair.rotation.y = seat.facing;
        group.add(chair);
      }
    }

    const ringRadius = seatKind === 'booth' ? 0.95 : radius + 0.72;
    const ringMaterial = new THREE.MeshBasicMaterial({
      color: STATUS_COLORS[data.status],
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(
      this.geometry(`ring-${ringRadius}`, () => new THREE.RingGeometry(ringRadius, ringRadius + 0.14, 56)),
      ringMaterial,
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.012;
    group.add(ring);

    for (const child of group.children) {
      child.castShadow = child !== ring;
      child.receiveShadow = true;
    }

    const dishes = new THREE.Group();
    group.add(dishes);
    group.traverse((o) => (o.userData['table'] ??= data.number));

    const labelEl = document.createElement('div');
    labelEl.className = 'table-label';
    labelEl.addEventListener('click', () => this.options.onSelect(data.number));
    const label = new CSS2DObject(labelEl);
    label.position.set(0, height + 1.25, 0);
    group.add(label);

    this.scene.add(group);
    const entry: TableEntry = {
      data,
      group,
      topMaterial,
      ring,
      ringMaterial,
      seats,
      seatKind,
      guests: [],
      served: false,
      dishes,
      label,
      labelEl,
      height,
      radius,
      length,
      depth,
    };
    this.tables.set(data.number, entry);
    return entry;
  }

  private removeTable(entry: TableEntry): void {
    for (const g of entry.guests) g.person.root.removeFromParent();
    detach(entry.group);
    this.tables.delete(entry.data.number);
    this.navDirty = true;
  }

  private refreshTable(entry: TableEntry, previous: TableVisual, animate: boolean): void {
    const {data} = entry;
    entry.ringMaterial.color.setHex(STATUS_COLORS[data.status]);
    this.refreshHighlight(entry);
    this.renderLabel(entry);

    // Clients : un personnage par convive installé.
    const wanted = data.status === 'occupied' ? Math.min(data.guests, entry.seats.length) : 0;
    const present = entry.guests.filter((g) => !g.leaving);
    for (let i = present.length; i < wanted; i++) this.addGuest(entry, i - present.length, animate);
    present.slice(wanted).forEach((g, i) => this.removeGuest(entry, g, i, animate));

    // Table libérée : les plats restés dessus sont débarrassés.
    if (previous.status === 'occupied' && data.status !== 'occupied' && entry.served) {
      if (animate) this.jobClear(entry);
      else this.setServed(entry, false);
    }
  }

  private refreshHighlight(entry: TableEntry): void {
    const selected = entry.data.number === this.selected;
    const hovered = entry.data.number === this.hovered;
    entry.topMaterial.emissive.setHex(selected ? SELECT_GLOW : hovered ? 0x6b4a2a : 0x000000);
    entry.topMaterial.emissiveIntensity = selected ? 0.35 : hovered ? 0.25 : 0;
    if (!selected) {
      entry.ring.scale.set(1, 1, 1);
      entry.ringMaterial.opacity = hovered ? 0.85 : 0.55;
    }
    entry.labelEl.classList.toggle('selected', selected);
  }

  /** Étiquette HTML : numéro, convives / capacité, et selon l'état heure de réservation ou commandes en cours. */
  private renderLabel(entry: TableEntry): void {
    const {data, labelEl} = entry;
    labelEl.dataset['status'] = data.status;
    labelEl.replaceChildren();
    const num = document.createElement('span');
    num.className = 'tl-num';
    num.textContent = String(data.number);
    const meta = document.createElement('span');
    meta.className = 'tl-meta';
    if (data.status === 'reserved' && data.reservationTime) {
      meta.textContent = `Résa ${data.reservationTime.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'})}`;
    } else if (data.status === 'occupied') {
      meta.textContent = `${data.guests}/${data.capacity}`;
    } else {
      meta.textContent = `${data.capacity} pl.`;
    }
    labelEl.append(num, meta);
    if (data.activeOrders > 0) {
      const orders = document.createElement('span');
      orders.className = 'tl-orders';
      orders.textContent = `${data.activeOrders} cmd`;
      labelEl.append(orders);
    }
  }

  /** Plats sur la table : une assiette et un verre devant chaque place. */
  private setServed(entry: TableEntry, served: boolean): void {
    entry.served = served;
    entry.dishes.clear();
    if (!served) return;
    const plateGeo = this.geometry('dish-plate', () => new THREE.CylinderGeometry(0.12, 0.1, 0.02, 20));
    const foodGeo = this.geometry('dish-food', () => new THREE.SphereGeometry(0.07, 12, 8));
    const glassGeo = this.geometry('dish-glass', () => new THREE.CylinderGeometry(0.035, 0.03, 0.12, 12));
    const white = this.kit.color(0xf4f2ee, 0.4);
    const glass = this.material(
      'glass',
      () => new THREE.MeshStandardMaterial({color: 0xdfeff7, transparent: true, opacity: 0.45, roughness: 0.1}),
    );
    entry.seats.forEach((seat, i) => {
      let spot: THREE.Vector3;
      if (entry.data.shape === 'round' && entry.seatKind !== 'booth') {
        spot = seat.position
          .clone()
          .setY(0)
          .setLength(Math.max(0.15, entry.radius - 0.18));
      } else if (entry.data.shape === 'square' && entry.seatKind !== 'booth') {
        spot = seat.position.clone().setY(0).setLength(0.22);
      } else {
        spot = new THREE.Vector3(seat.position.x, 0, Math.sign(seat.position.z) * (entry.depth / 2 - 0.17));
      }
      const y = entry.height + 0.035;
      const plate = new THREE.Mesh(plateGeo, white);
      plate.position.set(spot.x, y, spot.z);
      const food = new THREE.Mesh(
        foodGeo,
        this.kit.color(FOOD_COLORS[(entry.data.number + i) % FOOD_COLORS.length], 0.7),
      );
      food.position.set(spot.x, y + 0.03, spot.z);
      food.scale.set(1, 0.45, 1);
      const side = new THREE.Vector3(-spot.z, 0, spot.x).setLength(0.17);
      const cup = new THREE.Mesh(glassGeo, glass);
      cup.position.set(spot.x + side.x, y + 0.05, spot.z + side.z);
      entry.dishes.add(plate, food, cup);
    });
    entry.dishes.traverse((o) => (o.userData['table'] = entry.data.number));
  }

  // ------------------------------------------------------------ Passe et rail à tickets

  private ticketSlotX(rec: OrderRecord): number {
    const shown = [...this.orders.values()].filter((r) => isOnRail(r));
    const index = shown.includes(rec) ? shown.indexOf(rec) : shown.length;
    return PASS.x0 + 0.25 + (index % 30) * 0.22;
  }

  /** Tickets suspendus au-dessus de la passe : clair = en attente, bleuté = en préparation. */
  private layoutTickets(): void {
    const geometry = this.geometry('ticket', () => new THREE.BoxGeometry(0.15, 0.22, 0.006));
    let i = 0;
    for (const rec of this.orders.values()) {
      if (!isOnRail(rec)) {
        this.removeTicket(rec);
        continue;
      }
      if (!rec.ticket) {
        rec.ticket = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({roughness: 0.9}));
        this.ticketGroup.add(rec.ticket);
      }
      (rec.ticket.material as THREE.MeshStandardMaterial).color.setHex(
        rec.data.status === 'pending' ? 0xfff1c2 : 0xd3e3ff,
      );
      rec.ticket.position.set(PASS.x0 + 0.25 + (i % 30) * 0.22, 1.83, PASS.z + 0.22);
      i++;
    }
  }

  private removeTicket(rec: OrderRecord): void {
    if (!rec.ticket) return;
    rec.ticket.removeFromParent();
    (rec.ticket.material as THREE.Material).dispose();
    rec.ticket = null;
  }

  /** Assiette sous cloche posée sur la passe ; `slide` : elle arrive du poste qui l'a préparée. */
  private putOnPass(rec: OrderRecord, slide: boolean): void {
    if (rec.plate) return;
    const plate = new THREE.Group();
    const white = this.kit.color(0xf4f2ee, 0.4);
    const metal = this.kit.color(0xd5d8dc, 0.25, 0.8);
    plate.add(
      new THREE.Mesh(
        this.geometry('pass-plate', () => new THREE.CylinderGeometry(0.17, 0.14, 0.025, 22)),
        white,
      ),
    );
    const dome = new THREE.Mesh(
      this.geometry('pass-dome', () => new THREE.SphereGeometry(0.15, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2)),
      metal,
    );
    dome.position.y = 0.015;
    const knob = new THREE.Mesh(
      this.geometry('pass-knob', () => new THREE.SphereGeometry(0.025, 8, 6)),
      metal,
    );
    knob.position.y = 0.17;
    plate.add(dome, knob);
    plate.traverse((o) => (o.castShadow = true));
    const el = document.createElement('div');
    el.className = 'pass-label';
    el.textContent = `T${rec.data.table}`;
    const label = new CSS2DObject(el);
    label.position.y = 0.42;
    plate.add(label);
    const origin = slide ? this.stationFor(rec.data.stations[0] ?? '')?.origin : undefined;
    plate.position.copy(origin ?? new THREE.Vector3(0, PASS.top, PASS.z));
    plate.userData['target'] = plate.position.clone();
    this.passGroup.add(plate);
    rec.plate = plate;
  }

  private removePlate(rec: OrderRecord): void {
    if (!rec.plate) return;
    detach(rec.plate);
    rec.plate = null;
  }

  private layoutPass(): void {
    const ready = [...this.orders.values()].filter((r) => r.plate).sort((a, b) => a.readyAt - b.readyAt);
    ready.forEach((rec, i) => {
      const x = PASS.x0 + 0.35 + (i % 14) * 0.48;
      (rec.plate!.userData['target'] as THREE.Vector3).set(x, PASS.top, PASS.z + (i >= 14 ? -0.2 : 0.05));
      if (this.options.reducedMotion) rec.plate!.position.copy(rec.plate!.userData['target'] as THREE.Vector3);
    });
    const any = ready.length > 0;
    this.lampMaterial.emissiveIntensity = any ? 1.8 : 0.15;
    this.passLight.intensity = any ? 6 : 0;
  }

  /** Assiettes qui glissent du poste vers leur place, tickets qui se balancent. */
  private animatePass(dt: number, t: number): void {
    for (const plate of this.passGroup.children) {
      const target = plate.userData['target'] as THREE.Vector3;
      const d = plate.position.distanceTo(target);
      if (d < 0.002) continue;
      plate.position.lerp(target, Math.min(1, dt * 3.2));
      // Petit arc au-dessus des plans de travail pendant le trajet.
      plate.position.y = target.y + Math.min(0.35, d * 0.25);
    }
    if (this.options.reducedMotion) return;
    this.ticketGroup.children.forEach((ticket, i) => (ticket.rotation.z = Math.sin(t * 1.8 + i) * 0.06));
  }

  // ------------------------------------------------------------ Postes de cuisine

  private stationFor(id: string): StationRig | undefined {
    return this.stations.find((s) => s.id === id) ?? this.defaultStation();
  }

  /** Plat sans poste (ou poste inconnu) : poste chaud, sinon le premier poste. */
  private defaultStation(): StationRig | undefined {
    return this.stations.find((s) => s.kind === 'hot') ?? this.stations[0];
  }

  /** Charge de chaque poste : commandes en préparation qui comportent un de ses plats. */
  private recountStations(): void {
    const counts = new Map<string, number>();
    for (const rec of this.orders.values()) {
      if (rec.data.status !== 'in_preparation') continue;
      const ids = new Set(rec.data.stations.map((id) => this.stationFor(id)?.id).filter((id): id is string => !!id));
      for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    for (const rig of this.stations) {
      rig.active = counts.get(rig.id) ?? 0;
      rig.labelEl.dataset['active'] = String(rig.active > 0);
      const count = rig.labelEl.querySelector('b');
      if (count) count.textContent = rig.active > 0 ? `${rig.active} en cours` : 'au calme';
    }
  }

  private stationLabel(name: string, position: THREE.Vector3, parent: THREE.Object3D): HTMLElement {
    const el = document.createElement('div');
    el.className = 'station-label';
    const n = document.createElement('span');
    n.textContent = name;
    const c = document.createElement('b');
    c.textContent = 'au calme';
    el.append(n, c);
    const label = new CSS2DObject(el);
    label.position.copy(position);
    parent.add(label);
    return el;
  }

  /** Un poste en cuisine : plan de travail, équipement selon le type, cuisinier. */
  private buildKitchenStation(s: StationVisual, kind: StationKind, x: number, width: number): StationRig {
    const group = new THREE.Group();
    group.position.x = x;
    const k = this.kit;
    const w = width - 0.25;
    const add = <T extends THREE.Object3D>(o: T, px: number, py: number, pz: number): T => {
      o.position.set(px, py, pz);
      o.traverse((c) => (c.castShadow = c.receiveShadow = true));
      group.add(o);
      return o;
    };
    const counterColor = kind === 'hot' ? 0x45484e : kind === 'pastry' ? 0xe8e1d6 : 0xc9cdd2;
    add(
      new THREE.Mesh(new THREE.BoxGeometry(w, 0.9, 0.7), k.color(counterColor, 0.4, kind === 'pastry' ? 0 : 0.6)),
      0,
      0.45,
      KITCHEN.workZ,
    );
    this.staticBlocks.push((g) => g.blockRect(x, KITCHEN.workZ, w, 0.7, 0, PAD));

    const cook = createPerson(
      k,
      {
        top: 0xf7f7f4,
        bottom: 0x2f3542,
        skin: SKIN_COLORS[(s.position + 2) % SKIN_COLORS.length],
        apron: 0xe9e9e6,
        toque: true,
      },
      s.position * 1.3,
    );
    cook.root.position.set(0, 0, KITCHEN.cookZ);
    group.add(cook.root);
    const labelEl = this.stationLabel(s.name, new THREE.Vector3(0, 2.45, KITCHEN.cookZ), group);
    const top = 0.9;
    const spacing = Math.min(0.55, (w - 0.3) / 3);
    const steamMat = this.material(
      'steam',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.35,
          roughness: 1,
          depthWrite: false,
        }),
    );
    const steamGeo = this.geometry('steam', () => new THREE.SphereGeometry(0.07, 8, 6));
    const makeSteam = (px: number, py: number, pz: number) => {
      const puffs: THREE.Mesh[] = [];
      for (let j = 0; j < 4; j++) {
        const puff = new THREE.Mesh(steamGeo, steamMat);
        puff.position.set(px, py, pz);
        group.add(puff);
        puffs.push(puff);
      }
      return {puffs, px, py, pz};
    };
    const animateSteam = (steam: ReturnType<typeof makeSteam>, on: boolean, t: number, seed: number) => {
      steam.puffs.forEach((puff, j) => {
        puff.visible = on;
        if (!on) return;
        const ph = (t * 0.55 + j / steam.puffs.length + seed * 0.17) % 1;
        puff.position.set(steam.px + Math.sin(ph * 6 + j) * 0.05, steam.py + ph * 0.8, steam.pz);
        puff.scale.setScalar(0.5 + ph * 1.6 * (1 - ph * 0.6));
      });
    };
    let tick: (t: number) => void;
    let pose: Pose = 'stir';

    if (kind === 'hot') {
      // Piano : brûleurs, casserole, poêle et marmite ; flammes et vapeur quand ça cuit.
      add(
        new THREE.Mesh(new THREE.BoxGeometry(w, 0.03, 0.7), k.color(0x1f2124, 0.5, 0.4)),
        0,
        top + 0.015,
        KITCHEN.workZ,
      );
      const flameMat = this.material(
        'flame',
        () =>
          new THREE.MeshStandardMaterial({
            color: 0xff8a2a,
            emissive: 0xff5a00,
            emissiveIntensity: 2.2,
            transparent: true,
            opacity: 0.85,
          }),
      );
      const flameGeo = this.geometry('flame', () => new THREE.ConeGeometry(0.11, 0.1, 12, 1, true));
      const steel = k.color(0xbfc4c9, 0.3, 0.8);
      const dark = k.color(0x2a2a2c, 0.5, 0.5);
      const burners = [-spacing, 0, spacing].map((bx, i) => {
        const z = KITCHEN.workZ + 0.05;
        const flame = add(new THREE.Mesh(flameGeo, flameMat), bx, top + 0.08, z);
        flame.rotation.x = Math.PI;
        flame.castShadow = false;
        let vessel: THREE.Object3D;
        let content: THREE.Object3D;
        let vesselTop: number;
        if (i === 1) {
          vessel = add(new THREE.Group(), bx, top + 0.06, z);
          vessel.add(
            new THREE.Mesh(
              this.geometry('pan', () => new THREE.CylinderGeometry(0.2, 0.16, 0.05, 20)),
              dark,
            ),
          );
          const handle = new THREE.Mesh(
            this.geometry('pan-handle', () => new THREE.BoxGeometry(0.04, 0.03, 0.32)),
            dark,
          );
          handle.position.set(0, 0.02, -0.34);
          vessel.add(handle);
          content = new THREE.Group();
          for (let j = 0; j < 4; j++) {
            const bit = new THREE.Mesh(
              this.geometry('pan-bit', () => new THREE.SphereGeometry(0.045, 8, 6)),
              k.color(FOOD_COLORS[j % FOOD_COLORS.length], 0.7),
            );
            bit.position.set(Math.cos(j * 1.6) * 0.09, 0.04, Math.sin(j * 1.6) * 0.09);
            content.add(bit);
          }
          vessel.add(content);
          vesselTop = top + 0.12;
        } else {
          const h = i === 0 ? 0.24 : 0.2;
          vessel = add(new THREE.Group(), bx, top + 0.04 + h / 2, z);
          vessel.add(
            new THREE.Mesh(
              this.geometry(`pot-${h}`, () => new THREE.CylinderGeometry(0.16, 0.15, h, 20)),
              steel,
            ),
          );
          content = new THREE.Mesh(
            this.geometry('pot-liquid', () => new THREE.CylinderGeometry(0.145, 0.145, 0.01, 20)),
            k.color(i === 0 ? 0xc0652e : 0x9a7a3a, 0.4),
          );
          content.position.y = h / 2 - 0.02;
          vessel.add(content);
          vesselTop = top + 0.06 + h;
        }
        return {flame, vessel, content, base: vessel.position.y, steam: makeSteam(bx, vesselTop, z)};
      });
      tick = (t) => {
        const n = Math.min(3, rigActive());
        burners.forEach((b, i) => {
          const on = i < n;
          b.flame.visible = on;
          b.flame.scale.set(1, 1 + Math.sin(t * 22 + i * 2) * 0.3, 1);
          b.content.visible = on;
          // La poêle saute.
          b.vessel.position.y = b.base + (on && i === 1 ? Math.max(0, Math.sin(t * 5)) * 0.06 : 0);
          b.vessel.rotation.x = on && i === 1 ? Math.sin(t * 5) * 0.08 : 0;
          animateSteam(b.steam, on, t, i);
        });
      };
    } else {
      // Froid (dressage) ou pâtisserie : planche ou bol, assiettes qui se garnissent au fil du travail.
      const cold = kind === 'cold';
      add(
        new THREE.Mesh(new THREE.BoxGeometry(w, 0.03, 0.7), k.color(cold ? 0xdfe3e7 : 0xf1ece4, 0.25, cold ? 0.6 : 0)),
        0,
        top + 0.015,
        KITCHEN.workZ,
      );
      const tool = new THREE.Group();
      if (cold) {
        add(
          new THREE.Mesh(
            this.geometry('board', () => new THREE.BoxGeometry(0.45, 0.03, 0.3)),
            k.color(0xb08454, 0.7),
          ),
          0,
          top + 0.045,
          KITCHEN.workZ - 0.18,
        );
        for (let j = 0; j < 3; j++) {
          add(
            new THREE.Mesh(
              this.geometry('veg', () => new THREE.SphereGeometry(0.045, 8, 6)),
              k.color([0xc0392b, 0x6f9e4a, 0xe0c068][j], 0.6),
            ),
            -0.12 + j * 0.1,
            top + 0.09,
            KITCHEN.workZ - 0.18,
          );
        }
        const blade = new THREE.Mesh(
          this.geometry('knife', () => new THREE.BoxGeometry(0.015, 0.03, 0.24)),
          k.color(0xdfe3e7, 0.2, 0.9),
        );
        blade.position.z = 0.1;
        tool.add(blade);
        pose = 'chop';
      } else {
        const bowl = add(
          new THREE.Mesh(
            this.geometry(
              'bowl',
              () => new THREE.SphereGeometry(0.16, 18, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
            ),
            k.color(0xf4f2ee, 0.4),
          ),
          0,
          top + 0.17,
          KITCHEN.workZ - 0.15,
        );
        bowl.add(
          new THREE.Mesh(
            this.geometry('batter', () => new THREE.CylinderGeometry(0.14, 0.14, 0.01, 18)),
            k.color(0x6b3b22, 0.5),
          ),
        );
        add(
          new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.42, 0.3), k.color(0xb5482f, 0.4, 0.2)),
          Math.min(0.9, w / 2 - 0.2),
          top + 0.21,
          KITCHEN.workZ - 0.12,
        );
        const whisk = new THREE.Mesh(
          this.geometry('whisk', () => new THREE.CylinderGeometry(0.008, 0.008, 0.22, 6)),
          k.color(0xdfe3e7, 0.2, 0.9),
        );
        whisk.position.y = -0.1;
        tool.add(whisk);
        pose = 'whisk';
      }
      cook.handR.add(tool);
      const pieceGeo = this.geometry('piece', () => new THREE.SphereGeometry(0.035, 8, 6));
      const plates = [-spacing, 0, spacing].map((px, i) => {
        const plate = add(new THREE.Group(), px, top + 0.04, KITCHEN.workZ + 0.15);
        plate.add(
          new THREE.Mesh(
            this.geometry('dish-plate', () => new THREE.CylinderGeometry(0.12, 0.1, 0.02, 20)),
            k.color(0xf4f2ee, 0.4),
          ),
        );
        const pieces: THREE.Mesh[] = [];
        for (let j = 0; j < 5; j++) {
          const piece = new THREE.Mesh(
            pieceGeo,
            k.color(cold ? [0x6f9e4a, 0xc0392b, 0xe0c068][j % 3] : [0x5a3020, 0xe8d9b5, 0xb5482f][j % 3], 0.6),
          );
          const a = j * 1.3 + i;
          piece.position.set(j === 0 ? 0 : Math.cos(a) * 0.06, 0.03, j === 0 ? 0 : Math.sin(a) * 0.06);
          plate.add(piece);
          pieces.push(piece);
        }
        return {plate, pieces};
      });
      tick = (t) => {
        const n = Math.min(3, rigActive());
        tool.visible = n > 0;
        plates.forEach((p, i) => {
          const on = i < n;
          p.plate.visible = on;
          // L'assiette se garnit pièce par pièce, puis on recommence.
          const progress = (t * 0.22 + i * 0.33) % 1;
          p.pieces.forEach((piece, j) => (piece.visible = on && progress * 6 > j + 0.5));
        });
      };
    }

    const rig: StationRig = {
      id: s.id,
      name: s.name,
      kind,
      group,
      origin: new THREE.Vector3(x, top + 0.2, KITCHEN.workZ + 0.15),
      active: 0,
      labelEl,
      tick: (t) => {
        tick(t);
        animatePerson(cook, rig.active > 0 ? pose : 'stand', false, false, t, 0);
      },
    };
    const rigActive = () => rig.active;
    return rig;
  }

  /** Le barman derrière le comptoir : il verse les boissons, les verres se remplissent. */
  private buildBarStation(s: StationVisual): StationRig {
    const group = new THREE.Group();
    const k = this.kit;
    const counterTop = 1.16;
    const tender = createPerson(
      k,
      {top: 0x2b2522, bottom: 0x2b2522, skin: SKIN_COLORS[2], hair: HAIR_COLORS[3], apron: 0x5a3826},
      4.2,
    );
    tender.root.position.set(BAR.tenderX, 0, BAR.tenderZ);
    group.add(tender.root);
    const bottle = new THREE.Group();
    const bottleBody = new THREE.Mesh(
      this.geometry('bottle', () => new THREE.CylinderGeometry(0.045, 0.045, 0.22, 10)),
      k.color(0x2f6b3c, 0.15),
    );
    bottleBody.position.y = -0.08;
    bottle.add(bottleBody);
    tender.handR.add(bottle);
    const glassMat = this.material(
      'glass',
      () => new THREE.MeshStandardMaterial({color: 0xdfeff7, transparent: true, opacity: 0.45, roughness: 0.1}),
    );
    const liquids = [0x7a2e2a, 0xe0c068, 0x5a3020];
    const glasses = [0, 1, 2].map((i) => {
      const x = BAR.tenderX - 0.45 + i * 0.32;
      const glass = new THREE.Mesh(
        this.geometry('bar-glass', () => new THREE.CylinderGeometry(0.05, 0.042, 0.15, 14)),
        glassMat,
      );
      glass.position.set(x, counterTop + 0.075, BAR.z - 0.12);
      const liquid = new THREE.Mesh(
        this.geometry('bar-liquid', () => new THREE.CylinderGeometry(0.042, 0.036, 0.13, 14).translate(0, 0.065, 0)),
        k.color(liquids[i], 0.3),
      );
      liquid.position.set(x, counterTop + 0.01, BAR.z - 0.12);
      group.add(glass, liquid);
      return {glass, liquid};
    });
    const labelEl = this.stationLabel(s.name, new THREE.Vector3(BAR.tenderX, 2.45, BAR.tenderZ), group);
    const rig: StationRig = {
      id: s.id,
      name: s.name,
      kind: 'bar',
      group,
      origin: new THREE.Vector3(BAR.tenderX, counterTop + 0.1, BAR.z),
      active: 0,
      labelEl,
      tick: (t) => {
        const n = Math.min(3, rig.active);
        bottle.visible = n > 0;
        glasses.forEach((g, i) => {
          const on = i < n;
          g.glass.visible = on;
          g.liquid.visible = on;
          g.liquid.scale.y = Math.max(0.02, (t * 0.3 + i * 0.3) % 1);
        });
        animatePerson(tender, n > 0 ? 'pour' : 'stand', false, false, t, 0);
      },
    };
    return rig;
  }

  // ------------------------------------------------------------ Décor

  /** Regroupe dans un groupe tout ce qu'une fonction de construction ajoute à la scène. */
  private collect(build: () => void): THREE.Group {
    const before = new Set(this.scene.children);
    build();
    const group = new THREE.Group();
    for (const child of [...this.scene.children]) {
      if (!before.has(child)) group.add(child);
    }
    this.scene.add(group);
    return group;
  }

  /** Décor d'un étage : salle intérieure (parquet, murs, fenêtres) ou toit-terrasse (dallage, garde-corps). */
  private buildUpperRoom(style: LevelStyle): void {
    const width = ROOM.maxX - ROOM.minX;
    const depth = ROOM.maxZ - ROOM.minZ;
    const rooftop = style === 'rooftop';
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(width, depth),
      new THREE.MeshStandardMaterial({
        map: rooftop ? tileTexture(11, 8) : parquetTexture(6, 4.5),
        roughness: rooftop ? 0.9 : 0.75,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
    const addBox = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
    };
    if (rooftop) {
      // Garde-corps vitré et jardinières.
      const glass = new THREE.MeshStandardMaterial({color: 0xbfd4e6, transparent: true, opacity: 0.35, roughness: 0.1});
      const rail = new THREE.MeshStandardMaterial({color: 0x3b4250, metalness: 0.6, roughness: 0.4});
      addBox(width, 1.0, 0.06, 0, 0.5, ROOM.minZ, glass);
      addBox(width, 1.0, 0.06, 0, 0.5, ROOM.maxZ, glass);
      addBox(0.06, 1.0, depth, ROOM.minX, 0.5, 0, glass);
      addBox(0.06, 1.0, depth, ROOM.maxX, 0.5, 0, glass);
      addBox(width, 0.06, 0.1, 0, 1.03, ROOM.minZ, rail);
      addBox(width, 0.06, 0.1, 0, 1.03, ROOM.maxZ, rail);
      const planter = new THREE.MeshStandardMaterial({color: 0x8b6b4f, roughness: 0.9});
      const leaves = new THREE.MeshStandardMaterial({color: 0x4f7d4a, roughness: 0.9});
      for (const x of [-9.5, -3, 3.5, 9.5]) {
        addBox(1.8, 0.5, 0.6, x, 0.25, ROOM.minZ + 0.5, planter);
        addBox(1.6, 0.5, 0.45, x, 0.7, ROOM.minZ + 0.5, leaves);
      }
    } else {
      const wall = new THREE.MeshStandardMaterial({color: 0xe9e4dc, roughness: 0.95});
      const wainscot = new THREE.MeshStandardMaterial({color: 0x5f6b7a, roughness: 0.7});
      const windowMat = new THREE.MeshStandardMaterial({
        color: 0xa8c4dc,
        emissive: 0x5d7fa0,
        emissiveIntensity: 0.25,
        roughness: 0.2,
      });
      addBox(width, 3, 0.2, 0, 1.5, ROOM.minZ - 0.1, wall);
      addBox(0.2, 3, depth, ROOM.minX - 0.1, 1.5, 0, wall);
      addBox(width, 0.9, 0.06, 0, 0.45, ROOM.minZ + 0.03, wainscot);
      for (const x of [-7, -1, 5]) addBox(3.2, 1.6, 0.05, x, 1.8, ROOM.minZ + 0.02, windowMat);
      // Séparation basse du salon privé.
      addBox(0.15, 1.1, 9, 4, 0.55, 0.3, wainscot);
    }
    // Escalier vers le rez-de-chaussée, au même endroit à chaque niveau.
    const stairs = new THREE.MeshStandardMaterial({color: 0x6b5a4a, roughness: 0.7});
    for (let i = 0; i < 6; i++) addBox(2.2, 0.12 + i * 0.12, 0.45, 9.4, (0.12 + i * 0.12) / 2, 5.2 + i * 0.45, stairs);
    const el = document.createElement('div');
    el.className = 'zone-label';
    el.textContent = 'Escalier';
    const label = new CSS2DObject(el);
    label.position.set(9.4, 1.4, 6.3);
    this.scene.add(label);
  }

  private buildLights(small: boolean): void {
    this.scene.add(new THREE.HemisphereLight(0xfff4e6, 0x8a7a6a, 1.15));
    const sun = new THREE.DirectionalLight(0xfff0dc, 2.0);
    sun.position.set(-9, 20, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
    const cam = sun.shadow.camera;
    cam.left = -15;
    cam.right = 15;
    cam.top = 13;
    cam.bottom = -13;
    cam.near = 1;
    cam.far = 55;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);
    // Lumière chaude des suspensions au-dessus de la salle.
    const warm = new THREE.PointLight(0xffb36b, 16, 14, 1.6);
    warm.position.set(0, 4, -0.5);
    this.scene.add(warm);
  }

  /**
   * Rez-de-chaussée vu en maquette : cuisine ouverte au fond (postes + passe),
   * bar à droite, toilettes au fond à gauche, salle sur parquet, banquettes
   * contre le mur, façade vitrée avec sas d'entrée, terrasse sur la rue.
   */
  private buildRoom(): void {
    const box = (
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material,
      solid = false,
    ) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
      if (solid) this.staticBlocks.push((g) => g.blockRect(x, z, w, d, 0, PAD));
      return m;
    };
    const plane = (w: number, d: number, x: number, z: number, mat: THREE.Material, y = 0) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, y, z);
      m.receiveShadow = true;
      this.scene.add(m);
    };

    // Sols.
    const ground = new THREE.Mesh(new THREE.CircleGeometry(70, 48), this.groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    this.scene.add(ground);
    const indoorDepth = ROOM.facadeZ - ROOM.minZ;
    plane(
      22,
      indoorDepth,
      0,
      ROOM.minZ + indoorDepth / 2,
      new THREE.MeshStandardMaterial({map: parquetTexture(6, 3.4), roughness: 0.75}),
    );
    plane(10.15, 3.4, -0.2, -6.3, new THREE.MeshStandardMaterial({map: tileTexture(7, 2.4), roughness: 0.8}), 0.004);
    plane(5.8, 3.4, -8.1, -6.3, new THREE.MeshStandardMaterial({map: tileTexture(4, 2.4), roughness: 0.8}), 0.004);
    plane(6.2, 3.1, 7.9, -6.45, new THREE.MeshStandardMaterial({color: 0x4a3a30, roughness: 0.8}), 0.004);
    plane(
      22,
      ROOM.maxZ - ROOM.facadeZ,
      0,
      (ROOM.maxZ + ROOM.facadeZ) / 2,
      new THREE.MeshStandardMaterial({map: tileTexture(11, 1.7), roughness: 0.9}),
      -0.004,
    );
    // Paillasson du sas.
    plane(
      1.6,
      0.9,
      DOOR_X,
      ROOM.facadeZ + 0.55,
      new THREE.MeshStandardMaterial({color: 0x3a3330, roughness: 1}),
      0.008,
    );

    const wall = new THREE.MeshStandardMaterial({color: 0xefe6da, roughness: 0.95});
    const cap = new THREE.MeshStandardMaterial({color: 0x2a2d33, roughness: 0.6});
    const wainscot = new THREE.MeshStandardMaterial({color: 0x7c4f37, roughness: 0.7});
    const glass = new THREE.MeshStandardMaterial({
      color: 0xbcd3e3,
      transparent: true,
      opacity: 0.22,
      roughness: 0.05,
      depthWrite: false,
    });
    const steel = new THREE.MeshStandardMaterial({color: 0xbfc4c9, metalness: 0.75, roughness: 0.3});
    const wood = new THREE.MeshStandardMaterial({color: 0x5a3826, roughness: 0.5});
    const marble = new THREE.MeshStandardMaterial({color: 0xe9e2d6, roughness: 0.25});
    const H = 2.6;

    // Murs extérieurs (arête sombre sur le dessus, comme une maquette coupée).
    box(22.4, H, 0.2, 0, H / 2, ROOM.minZ - 0.1, wall, true);
    box(22.4, 0.06, 0.24, 0, H + 0.03, ROOM.minZ - 0.1, cap);
    box(0.2, H, 12.6, ROOM.maxX + 0.1, H / 2, ROOM.minZ + 6.3, wall, true);
    box(0.24, 0.06, 12.6, ROOM.maxX + 0.1, H + 0.03, ROOM.minZ + 6.3, cap);
    // Mur gauche : allège basse et grandes baies vitrées.
    box(0.2, 0.9, 12.6, ROOM.minX - 0.1, 0.45, ROOM.minZ + 6.3, wall, true);
    box(0.06, 1.5, 12.6, ROOM.minX - 0.1, 1.65, ROOM.minZ + 6.3, glass);
    box(0.24, 0.2, 12.6, ROOM.minX - 0.1, H - 0.1, ROOM.minZ + 6.3, cap);
    for (let z = ROOM.minZ; z <= ROOM.facadeZ + 0.01; z += 2.1) box(0.12, H, 0.12, ROOM.minX - 0.1, H / 2, z, cap);
    // Lambris le long de la salle.
    box(0.05, 0.9, 7.4, ROOM.maxX - 0.02, 0.45, 1.0, wainscot);
    // Tableaux au-dessus des banquettes.
    for (const z of [-0.9, 1.2, 3.3])
      box(
        0.04,
        0.6,
        0.9,
        ROOM.maxX - 0.03,
        1.75,
        z,
        new THREE.MeshStandardMaterial({color: [0x8a5a3a, 0x3e5c76, 0xa0484a][Math.round(z + 1) % 3], roughness: 0.6}),
      );

    // Façade vitrée et sas d'entrée.
    for (const [x0, x1] of [
      [ROOM.minX, DOOR.x0],
      [DOOR.x1, ROOM.maxX],
    ]) {
      const w = x1 - x0;
      box(w, 0.25, 0.16, (x0 + x1) / 2, 0.125, ROOM.facadeZ, cap, true);
      box(w, 1.95, 0.05, (x0 + x1) / 2, 1.22, ROOM.facadeZ, glass);
      for (let x = x0; x <= x1 + 0.01; x += w / Math.max(1, Math.round(w / 2.2)))
        box(0.1, H, 0.1, x, H / 2, ROOM.facadeZ, cap);
    }
    box(DOOR.x1 - DOOR.x0 + 0.2, 0.2, 0.16, DOOR_X, H - 0.1, ROOM.facadeZ, cap);
    for (const x of [DOOR.x0, DOOR.x1]) {
      box(0.05, 2.2, 1.1, x, 1.1, ROOM.facadeZ + 0.55, glass);
      box(0.08, 0.08, 1.1, x, 2.2, ROOM.facadeZ + 0.55, cap);
      this.staticBlocks.push((g) => g.blockRect(x, ROOM.facadeZ + 0.55, 0.05, 1.1, 0, PAD * 0.5));
    }
    this.label('Entrée', DOOR_X, 0.05, ROOM.facadeZ + 1.6);

    // Toilettes (fond gauche) : cloisons, porte, deux cabines.
    box(0.15, 2.4, 3.4, -5.2, 1.2, -6.3, wall, true);
    box(2.4, 2.4, 0.15, -9.8, 1.2, -4.6, wall, true);
    box(2.6, 2.4, 0.15, -6.5, 1.2, -4.6, wall, true);
    box(0.8, 2.1, 0.06, -8.2, 1.05, -4.6, wood);
    box(0.08, 1.8, 2.0, -8.2, 0.9, -7.0, wall);
    const porcelain = new THREE.MeshStandardMaterial({color: 0xf6f6f4, roughness: 0.3});
    for (const x of [-9.6, -6.8]) {
      box(0.4, 0.42, 0.55, x, 0.21, -7.55, porcelain);
      box(0.42, 0.5, 0.18, x, 0.65, -7.88, porcelain);
    }
    this.label('Toilettes', -8.1, 2.7, -6.3);

    // Cuisine ouverte : arrière-cuisine contre le mur, passe en inox vers la salle.
    box(9.6, 0.9, 0.45, -0.2, 0.45, -7.75, steel, true);
    box(9.6, 0.04, 0.3, -0.2, 1.7, -7.85, steel);
    box(9.6, 0.04, 0.3, -0.2, 2.15, -7.85, steel);
    box(0.15, 2.4, 3.0, 4.8, 1.2, -6.5, wall, true);
    box(PASS.x1 - PASS.x0, 1.05, 0.6, (PASS.x0 + PASS.x1) / 2, 0.525, PASS.z, steel, true);
    box(
      PASS.x1 - PASS.x0 + 0.1,
      0.04,
      0.72,
      (PASS.x0 + PASS.x1) / 2,
      PASS.top - 0.02,
      PASS.z,
      new THREE.MeshStandardMaterial({color: 0xe5e7ea, metalness: 0.8, roughness: 0.2}),
    );
    // Portes battantes de part et d'autre de la passe.
    box(PASS.x0 + 5.2, 1.9, 0.08, (PASS.x0 - 5.2) / 2, 0.95, PASS.z, wood, true);
    box(4.8 - PASS.x1, 1.9, 0.08, (PASS.x1 + 4.8) / 2, 0.95, PASS.z, wood, true);
    // Rail à tickets et lampes chauffantes au-dessus de la passe.
    for (const x of [PASS.x0 + 0.05, PASS.x1 - 0.05]) box(0.04, 1.0, 0.04, x, PASS.top + 0.5, PASS.z, steel);
    box(PASS.x1 - PASS.x0, 0.03, 0.04, (PASS.x0 + PASS.x1) / 2, 1.97, PASS.z + 0.22, steel);
    box(PASS.x1 - PASS.x0, 0.03, 0.3, (PASS.x0 + PASS.x1) / 2, PASS.top + 1.0, PASS.z, steel);
    for (let x = PASS.x0 + 0.6; x < PASS.x1; x += 1.2) {
      const lamp = box(0.45, 0.1, 0.22, x, PASS.top + 0.85, PASS.z - 0.05, this.lampMaterial);
      lamp.castShadow = false;
    }
    this.passLight.position.set((PASS.x0 + PASS.x1) / 2, PASS.top + 0.7, PASS.z);
    this.scene.add(this.passLight);
    this.label('Cuisine', -0.2, 2.9, -7.6);

    // Bar : comptoir face à la salle, retour côté cuisine, arrière-bar à bouteilles.
    box(BAR.x1 - BAR.x0, 1.1, 0.6, (BAR.x0 + BAR.x1) / 2, 0.55, BAR.z, wood, true);
    box(BAR.x1 - BAR.x0 + 0.1, 0.06, 0.78, (BAR.x0 + BAR.x1) / 2, 1.13, BAR.z, marble);
    box(0.6, 1.1, 1.2, BAR.x0 + 0.3, 0.55, BAR.z - 0.85, wood, true);
    box(5.6, 0.9, 0.5, 7.95, 0.45, -7.7, wood, true);
    box(5.6, 0.04, 0.3, 7.95, 1.45, -7.85, wood);
    box(5.6, 0.04, 0.3, 7.95, 1.9, -7.85, wood);
    const bottles = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.05, 0.05, 0.32, 10),
      new THREE.MeshStandardMaterial({roughness: 0.15, metalness: 0.1}),
      40,
    );
    const m = new THREE.Matrix4();
    const bottleColors = [0x2f6b3c, 0x7a2e2a, 0xc8a24a, 0x3a4f7a, 0x8a8f96];
    for (let i = 0; i < 40; i++) {
      m.makeTranslation(5.5 + (i % 20) * 0.26, 1.63 + Math.floor(i / 20) * 0.45, -7.85);
      bottles.setMatrixAt(i, m);
      bottles.setColorAt(i, new THREE.Color(bottleColors[i % bottleColors.length]));
    }
    this.scene.add(bottles);
    box(0.5, 0.42, 0.42, 9.9, 1.37, BAR.z - 0.1, steel);
    box(0.08, 0.35, 0.08, 8.9, 1.33, BAR.z - 0.1, steel);
    const bulb = new THREE.MeshStandardMaterial({color: 0xffe2b0, emissive: 0xffb36b, emissiveIntensity: 1.4});
    for (const x of [6.4, 8.0, 9.6]) {
      const lamp = new THREE.Mesh(
        this.geometry('bulb', () => new THREE.SphereGeometry(0.12, 12, 10)),
        bulb,
      );
      lamp.position.set(x, 2.45, BAR.z + 0.1);
      this.scene.add(lamp);
    }
    this.label('Bar', 8.0, 2.9, -7.6);

    // Plantes en pot et jardinières de terrasse (passage dégagé face à la porte).
    const planter = new THREE.MeshStandardMaterial({color: 0x8b6b4f, roughness: 0.9});
    const leaves = new THREE.MeshStandardMaterial({color: 0x4f7d4a, roughness: 0.9});
    const plant = (x: number, z: number) => {
      box(0.5, 0.5, 0.5, x, 0.25, z, planter, true);
      const foliage = new THREE.Mesh(
        this.geometry('foliage', () => new THREE.IcosahedronGeometry(0.42, 1)),
        leaves,
      );
      foliage.position.set(x, 0.95, z);
      foliage.scale.set(1, 1.3, 1);
      foliage.castShadow = true;
      this.scene.add(foliage);
    };
    plant(-10.45, 4.05);
    plant(10.45, -3.6);
    plant(-10.45, -3.95);
    plant(4.4, 4.05);
    for (const [from, to] of [
      [-10.8, DOOR.x0 - 0.3],
      [DOOR.x1 + 0.3, 10.8],
    ]) {
      box(to - from, 0.45, 0.45, (from + to) / 2, 0.225, ROOM.maxZ - 0.15, planter, true);
      for (let x = from + 0.4; x < to; x += 0.75) {
        const bush = new THREE.Mesh(
          this.geometry('bush', () => new THREE.IcosahedronGeometry(0.32, 1)),
          leaves,
        );
        bush.position.set(x, 0.62, ROOM.maxZ - 0.15);
        bush.castShadow = true;
        this.scene.add(bush);
      }
    }
    this.label('Terrasse', -9.4, 0.05, 7.3);
  }

  private label(text: string, x: number, y: number, z: number): void {
    const el = document.createElement('div');
    el.className = 'zone-label';
    el.textContent = text;
    const obj = new CSS2DObject(el);
    obj.position.set(x, y, z);
    this.scene.add(obj);
  }

  private createChair(): THREE.Group {
    const wood = this.material('chair', () => new THREE.MeshStandardMaterial({color: 0x7a4f35, roughness: 0.6}));
    const chair = new THREE.Group();
    const seat = new THREE.Mesh(
      this.geometry('chair-seat', () => new THREE.BoxGeometry(0.42, 0.05, 0.42)),
      wood,
    );
    seat.position.y = 0.46;
    const back = new THREE.Mesh(
      this.geometry('chair-back', () => new THREE.BoxGeometry(0.42, 0.42, 0.05)),
      wood,
    );
    back.position.set(0, 0.7, 0.19);
    chair.add(seat, back);
    const leg = this.geometry('chair-leg', () => new THREE.BoxGeometry(0.04, 0.46, 0.04));
    for (const [x, z] of [
      [0.17, 0.17],
      [0.17, -0.17],
      [-0.17, 0.17],
      [-0.17, -0.17],
    ]) {
      const l = new THREE.Mesh(leg, wood);
      l.position.set(x, 0.23, z);
      chair.add(l);
    }
    chair.traverse((o) => (o.castShadow = o.receiveShadow = true));
    return chair;
  }

  private createStool(): THREE.Group {
    const metal = this.material(
      'stool-metal',
      () => new THREE.MeshStandardMaterial({color: 0x2b2522, metalness: 0.6, roughness: 0.4}),
    );
    const leather = this.material(
      'stool-seat',
      () => new THREE.MeshStandardMaterial({color: 0x8a3b2a, roughness: 0.6}),
    );
    const stool = new THREE.Group();
    const seat = new THREE.Mesh(
      this.geometry('stool-seat', () => new THREE.CylinderGeometry(0.19, 0.19, 0.07, 20)),
      leather,
    );
    seat.position.y = 0.76;
    const leg = new THREE.Mesh(
      this.geometry('stool-leg', () => new THREE.CylinderGeometry(0.035, 0.035, 0.74, 10)),
      metal,
    );
    leg.position.y = 0.37;
    const foot = new THREE.Mesh(
      this.geometry('stool-foot', () => new THREE.CylinderGeometry(0.2, 0.22, 0.03, 20)),
      metal,
    );
    foot.position.y = 0.015;
    stool.add(seat, leg, foot);
    stool.traverse((o) => (o.castShadow = o.receiveShadow = true));
    return stool;
  }

  /** Géométries et matériaux partagés : un seul exemplaire en mémoire GPU par forme. */
  private geometry(key: string, create: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let g = this.geometries.get(key);
    if (!g) this.geometries.set(key, (g = create()));
    return g;
  }

  private material<T extends THREE.Material>(key: string, create: () => T): T {
    let m = this.materials.get(key) as T | undefined;
    if (!m) this.materials.set(key, (m = create()));
    return m;
  }
}

function computeSeats(data: TableVisual, footprint: number): Seat[] {
  const seats: Seat[] = [];
  const facingOut = (x: number, z: number) => Math.atan2(x, z);
  if (data.shape === 'round') {
    const r = footprint + 0.42;
    for (let i = 0; i < data.capacity; i++) {
      const a = (i / data.capacity) * Math.PI * 2 + Math.PI / data.capacity;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      seats.push({position: new THREE.Vector3(x, 0, z), facing: facingOut(x, z)});
    }
  } else if (data.shape === 'square') {
    const d = 0.75;
    const spots = [
      [0, -d],
      [0, d],
      [-d, 0],
      [d, 0],
    ].slice(0, data.capacity);
    for (const [x, z] of spots) seats.push({position: new THREE.Vector3(x, 0, z), facing: facingOut(x, z)});
  } else {
    const perSide = Math.ceil(data.capacity / 2);
    const length = 0.65 * perSide + 0.3;
    for (let i = 0; i < data.capacity; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const j = Math.floor(i / 2);
      const x = -length / 2 + (length * (j + 0.5)) / perSide;
      const z = side * 0.88;
      seats.push({position: new THREE.Vector3(x, 0, z), facing: facingOut(0, z)});
    }
  }
  return seats;
}

function layoutChanged(a: TableVisual, b: TableVisual): boolean {
  return (
    a.x !== b.x ||
    a.z !== b.z ||
    a.rotation !== b.rotation ||
    a.shape !== b.shape ||
    a.capacity !== b.capacity ||
    a.zone !== b.zone
  );
}

function isOnRail(rec: OrderRecord): boolean {
  return rec.ticketShown && (rec.data.status === 'pending' || rec.data.status === 'in_preparation');
}

/** Type d'équipement d'après le nom du poste (configurable : rien n'est lié à un identifiant précis). */
function stationKind(s: StationVisual): StationKind {
  const key = `${s.id} ${s.name}`.toLowerCase();
  if (/bar|boisson|drink|cocktail|caf[eé]/.test(key)) return 'bar';
  if (/p[aâ]tis|dessert|pastry|sucr/.test(key)) return 'pastry';
  if (/froid|cold|salad|entr[eé]e|garde/.test(key)) return 'cold';
  return 'hot';
}

/**
 * Retire un objet de la scène avec ses étiquettes HTML : CSS2DRenderer ne
 * retire du DOM que l'étiquette elle-même retirée, pas celles de ses enfants.
 */
function detach(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    if (o instanceof CSS2DObject) o.element.remove();
  });
  obj.removeFromParent();
}

function resolve(target: Target): THREE.Vector3 {
  return typeof target === 'function' ? target() : target;
}

function shortestAngle(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/** Parquet généré (canvas) : aucune image à télécharger. */
function parquetTexture(repeatX: number, repeatY: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rows = 8;
  const h = size / rows;
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let r = 0; r < rows; r++) {
    let x = -rand() * 200;
    while (x < size) {
      const w = 160 + rand() * 140;
      const l = 52 + rand() * 9;
      ctx.fillStyle = `hsl(${27 + rand() * 6}, ${38 + rand() * 10}%, ${l}%)`;
      ctx.fillRect(x, r * h, w, h);
      ctx.fillStyle = 'rgba(60, 35, 20, 0.35)';
      ctx.fillRect(x, r * h, 2, h);
      x += w;
    }
    ctx.fillStyle = 'rgba(60, 35, 20, 0.4)';
    ctx.fillRect(0, r * h, size, 2);
  }
  return repeatTexture(canvas, repeatX, repeatY);
}

/** Dalles de pierre générées (terrasse, cuisine). */
function tileTexture(repeatX: number, repeatY: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const n = 4;
  const s = size / n;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      ctx.fillStyle = `hsl(32, 12%, ${78 + ((i * 7 + j * 3) % 5)}%)`;
      ctx.fillRect(i * s, j * s, s, s);
    }
  }
  ctx.strokeStyle = 'rgba(90, 80, 70, 0.35)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= n; i++) {
    ctx.beginPath();
    ctx.moveTo(i * s, 0);
    ctx.lineTo(i * s, size);
    ctx.moveTo(0, i * s);
    ctx.lineTo(size, i * s);
    ctx.stroke();
  }
  return repeatTexture(canvas, repeatX, repeatY);
}

function repeatTexture(canvas: HTMLCanvasElement, repeatX: number, repeatY: number): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
