import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {CSS2DObject, CSS2DRenderer} from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type {LevelStyle, TableShape, TableStatus} from '@resto/shared';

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

export type FloorSceneOptions = {
  onSelect: (table: number | null) => void;
  reducedMotion: boolean;
  /** Thème de l'interface au démarrage (fond et sol de la scène). */
  dark?: boolean;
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
const SKIN_COLORS = [0xf1c9a5, 0xd9a47c, 0xa8714f, 0x7a4b31];

/** Dimensions de la salle (mètres) — mêmes repères que le plan de salle du seed. */
const ROOM = {minX: -11, maxX: 11, minZ: -8, maxZ: 8, terraceZ: 3.4};
const AISLE_Z = -1.0;
const TERRACE_LANE_Z = 4.0;
const TERRACE_GATE_X = -3.8;
const CORRIDOR_X = 0.2;
const KITCHEN_Z = -5.1;
const WALK_SPEED = 2.4;

type Seat = {position: THREE.Vector3; facing: number};

type Avatar = {group: THREE.Group; scale: number; target: number; phase: number};

type TableEntry = {
  data: TableVisual;
  group: THREE.Group;
  topMaterial: THREE.MeshStandardMaterial;
  ring: THREE.Mesh;
  ringMaterial: THREE.MeshBasicMaterial;
  seats: Seat[];
  avatars: Avatar[];
  label: CSS2DObject;
  labelEl: HTMLElement;
  height: number;
};

type Waiter = {
  group: THREE.Group;
  tray: THREE.Object3D;
  home: THREE.Vector3;
  path: THREE.Vector3[];
  pauseUntil: number;
  busy: boolean;
  queue: (() => void)[];
  walkPhase: number;
};

/**
 * Jumeau numérique de la salle : rendu Three.js (WebGL) + étiquettes HTML
 * (CSS2DRenderer). Classe indépendante d'Angular : le composant lui donne
 * l'état des tables et réagit à la sélection ; la scène ne connaît aucune
 * règle métier.
 */
export class FloorScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly labelRenderer: CSS2DRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly clock = new THREE.Clock();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly resizeObserver: ResizeObserver;
  private readonly tables = new Map<number, TableEntry>();
  private readonly groundMaterial = new THREE.MeshStandardMaterial({color: BACKDROP.light.ground, roughness: 1});
  private readonly waiters: Waiter[] = [];
  /** Décor par style de niveau (le rez-de-chaussée est construit d'emblée, les autres à la demande). */
  private readonly decor = new Map<string, THREE.Group>();
  private level: string | null = null;
  private levelStyle: LevelStyle = 'ground';
  private readonly geometries = new Map<string, THREE.BufferGeometry>();
  private readonly materials = new Map<string, THREE.Material>();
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

  constructor(
    private readonly host: HTMLElement,
    private readonly options: FloorSceneOptions,
  ) {
    const {clientWidth: width, clientHeight: height} = host;
    const small = width < 700;

    this.renderer = new THREE.WebGLRenderer({antialias: true, powerPreference: 'high-performance'});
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
    this.scene.fog = new THREE.Fog(BACKDROP.light.sky, 38, 70);
    this.setTheme(options.dark ?? false);

    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 200);
    this.camera.position.set(0, 19, 19);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 42;
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.screenSpacePanning = false;
    this.controls.addEventListener('change', () => this.clampTarget());
    this.controls.addEventListener('start', () => (this.cameraTween = null));

    this.buildLights(small);
    this.decor.set('ground', this.collect(() => this.buildRoom()));
    this.decor.set('ground-staff', this.collect(() => this.buildWaiters()));

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerleave', this.onPointerLeave);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);

    this.renderer.setAnimationLoop(() => this.tick());
  }

  // ------------------------------------------------------------ API publique

  /** Synchronise la scène avec l'état des tables (création, couleurs, convives). */
  update(tables: TableVisual[]): void {
    for (const data of tables) {
      const entry = this.tables.get(data.number) ?? this.createTable(data);
      entry.data = data;
      entry.group.visible = this.level === null || data.level === this.level;
      this.refreshTable(entry);
    }
  }

  /**
   * Affiche un seul niveau : ses tables et le décor de son style (cuisine et
   * bar au rez-de-chaussée, salle intérieure, toit-terrasse). Les serveurs
   * animés ne circulent qu'au rez-de-chaussée, où se trouve la passe.
   */
  setLevel(level: string, style: LevelStyle): void {
    this.level = level;
    this.levelStyle = style;
    if (!this.decor.has(style)) this.decor.set(style, this.collect(() => this.buildUpperRoom(style)));
    for (const [key, group] of this.decor) {
      group.visible = key === style || (key === 'ground-staff' && style === 'ground');
    }
    for (const entry of this.tables.values()) entry.group.visible = entry.data.level === level;
    if (this.selected !== null && this.tables.get(this.selected)?.data.level !== level) this.select(null);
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

  /** Vue d'ensemble de la salle. */
  resetView(): void {
    this.flyTo(new THREE.Vector3(0, 19, 19), new THREE.Vector3(0, 0, 0));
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

  /**
   * Un serveur fait le trajet vers la table. `deliver` : il part de la passe
   * avec un plateau (commande servie) ; sinon il va prendre la commande puis
   * la transmet en cuisine (nouvelle commande).
   */
  sendWaiter(table: number, mode: 'deliver' | 'take-order'): void {
    const entry = this.tables.get(table);
    if (!entry || this.options.reducedMotion || !entry.group.visible || this.levelStyle !== 'ground') {
      return;
    }
    const waiter = this.waiters.find((w) => !w.busy) ?? this.waiters.reduce((a, b) => (a.queue.length <= b.queue.length ? a : b));
    const trip = () => {
      waiter.busy = true;
      waiter.tray.visible = mode === 'deliver';
      const route = this.routeTo(entry.data);
      waiter.path = [...route];
      waiter.queue.unshift(() => {
        waiter.tray.visible = false;
        waiter.path = [...route].reverse().slice(1).concat(waiter.home.clone());
        waiter.queue.unshift(() => (waiter.busy = false));
      });
    };
    if (waiter.busy) {
      waiter.queue.push(trip);
    } else {
      trip();
    }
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
      if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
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
    const dt = Math.min(this.clock.getDelta(), 0.1);
    const t = this.clock.elapsedTime;

    if (this.cameraTween) {
      const k = Math.min(1, (performance.now() - this.cameraTween.start) / this.cameraTween.duration);
      const e = 1 - Math.pow(1 - k, 3);
      this.camera.position.lerpVectors(this.cameraTween.fromPos, this.cameraTween.toPos, e);
      this.controls.target.lerpVectors(this.cameraTween.fromTarget, this.cameraTween.toTarget, e);
      if (k >= 1) this.cameraTween = null;
    }
    this.controls.update();

    for (const entry of this.tables.values()) {
      for (const avatar of entry.avatars) {
        avatar.scale += (avatar.target - avatar.scale) * Math.min(1, dt * 9);
        const s = Math.max(0.0001, avatar.scale);
        avatar.group.scale.setScalar(s);
        // Légère respiration : la salle « vit » même sans événement.
        avatar.group.children[0].position.y = 0.83 + Math.sin(t * 1.6 + avatar.phase) * 0.012;
      }
      entry.avatars = entry.avatars.filter((a) => {
        if (a.target === 0 && a.scale < 0.02) {
          entry.group.remove(a.group);
          return false;
        }
        return true;
      });
      if (entry.data.number === this.selected) {
        const pulse = 1 + Math.sin(t * 4) * 0.06;
        entry.ring.scale.set(pulse, pulse, 1);
        entry.ringMaterial.opacity = 0.75 + Math.sin(t * 4) * 0.2;
      }
    }

    for (const waiter of this.waiters) {
      this.moveWaiter(waiter, dt, t);
    }

    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  }

  private moveWaiter(waiter: Waiter, dt: number, t: number): void {
    const body = waiter.group.children[0];
    if (performance.now() < waiter.pauseUntil) {
      body.position.y = 0;
      return;
    }
    const next = waiter.path[0];
    if (!next) {
      body.position.y = 0;
      const job = waiter.queue.shift();
      if (job) {
        job();
        // Pause à l'arrivée à la table (prise de commande / service).
        waiter.pauseUntil = performance.now() + 1100;
      }
      return;
    }
    const pos = waiter.group.position;
    const delta = next.clone().sub(pos);
    delta.y = 0;
    const dist = delta.length();
    const step = WALK_SPEED * dt;
    if (dist <= step) {
      pos.copy(next);
      waiter.path.shift();
    } else {
      pos.add(delta.setLength(step));
      const heading = Math.atan2(delta.x, delta.z);
      waiter.group.rotation.y += shortestAngle(waiter.group.rotation.y, heading) * Math.min(1, dt * 10);
    }
    waiter.walkPhase += dt * 11;
    body.position.y = Math.abs(Math.sin(waiter.walkPhase)) * 0.05;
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
    const groups = [...this.tables.values()].filter((t) => t.group.visible).map((t) => t.group);
    const hit = this.raycaster.intersectObjects(groups, true)[0];
    let obj: THREE.Object3D | null = hit?.object ?? null;
    while (obj && obj.userData['table'] === undefined) obj = obj.parent;
    return obj ? (obj.userData['table'] as number) : null;
  }

  private flyTo(position: THREE.Vector3, target: THREE.Vector3): void {
    if (this.options.reducedMotion) {
      this.camera.position.copy(position);
      this.controls.target.copy(target);
      return;
    }
    this.cameraTween = {
      fromPos: this.camera.position.clone(),
      toPos: position,
      fromTarget: this.controls.target.clone(),
      toTarget: target,
      start: performance.now(),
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
    const {clientWidth: width, clientHeight: height} = this.host;
    if (!width || !height) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.labelRenderer.setSize(width, height);
  }

  // ------------------------------------------------------------ Tables

  private createTable(data: TableVisual): TableEntry {
    const group = new THREE.Group();
    group.position.set(data.x, 0, data.z);
    group.rotation.y = data.rotation;
    group.userData['table'] = data.number;
    const bar = data.zone === 'bar';
    const height = bar ? 1.05 : 0.76;

    const topMaterial = new THREE.MeshStandardMaterial({color: 0xb98557, roughness: 0.55, metalness: 0.02});
    const legMaterial = this.material('leg', () => new THREE.MeshStandardMaterial({color: 0x3b2f2a, roughness: 0.6, metalness: 0.3}));
    let footprint: number;

    if (data.shape === 'round') {
      const r = data.capacity <= 2 ? 0.42 : data.capacity <= 4 ? 0.62 : 0.82;
      footprint = r;
      const top = new THREE.Mesh(this.geometry(`round-top-${r}`, () => new THREE.CylinderGeometry(r, r, 0.05, 40)), topMaterial);
      top.position.y = height;
      const leg = new THREE.Mesh(this.geometry(`round-leg-${height}`, () => new THREE.CylinderGeometry(0.05, 0.05, height, 12)), legMaterial);
      leg.position.y = height / 2;
      const foot = new THREE.Mesh(this.geometry('round-foot', () => new THREE.CylinderGeometry(0.28, 0.32, 0.03, 24)), legMaterial);
      foot.position.y = 0.015;
      group.add(top, leg, foot);
    } else {
      const length = data.shape === 'square' ? 0.8 : 0.65 * Math.ceil(data.capacity / 2) + 0.3;
      const depth = data.shape === 'square' ? 0.8 : 0.9;
      footprint = Math.max(length, depth) / 2;
      const top = new THREE.Mesh(this.geometry(`box-top-${length}-${depth}`, () => new THREE.BoxGeometry(length, 0.05, depth)), topMaterial);
      top.position.y = height;
      group.add(top);
      const legGeometry = this.geometry(`box-leg-${height}`, () => new THREE.BoxGeometry(0.05, height, 0.05));
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const leg = new THREE.Mesh(legGeometry, legMaterial);
        leg.position.set(sx * (length / 2 - 0.08), height / 2, sz * (depth / 2 - 0.08));
        group.add(leg);
      }
    }

    const seats = this.computeSeats(data, footprint);
    for (const seat of seats) {
      const chair = bar ? this.createStool() : this.createChair();
      chair.position.copy(seat.position);
      chair.rotation.y = seat.facing;
      group.add(chair);
    }

    const ringMaterial = new THREE.MeshBasicMaterial({color: STATUS_COLORS[data.status], transparent: true, opacity: 0.55, depthWrite: false});
    const ring = new THREE.Mesh(this.geometry(`ring-${footprint}`, () => new THREE.RingGeometry(footprint + 0.72, footprint + 0.86, 56)), ringMaterial);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.012;
    group.add(ring);

    for (const child of group.children) {
      child.castShadow = child !== ring;
      child.receiveShadow = true;
    }
    group.traverse((o) => (o.userData['table'] ??= data.number));

    const labelEl = document.createElement('div');
    labelEl.className = 'table-label';
    labelEl.addEventListener('click', () => this.options.onSelect(data.number));
    const label = new CSS2DObject(labelEl);
    label.position.set(0, height + 1.25, 0);
    group.add(label);

    this.scene.add(group);
    const entry: TableEntry = {data, group, topMaterial, ring, ringMaterial, seats, avatars: [], label, labelEl, height};
    this.tables.set(data.number, entry);
    return entry;
  }

  private computeSeats(data: TableVisual, footprint: number): Seat[] {
    const seats: Seat[] = [];
    const facingCenter = (x: number, z: number) => Math.atan2(x, z);
    if (data.shape === 'round') {
      const r = footprint + 0.42;
      for (let i = 0; i < data.capacity; i++) {
        const a = (i / data.capacity) * Math.PI * 2 + Math.PI / data.capacity;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        seats.push({position: new THREE.Vector3(x, 0, z), facing: facingCenter(x, z)});
      }
    } else if (data.shape === 'square') {
      const d = 0.75;
      const spots = [[0, -d], [0, d], [-d, 0], [d, 0]].slice(0, data.capacity);
      for (const [x, z] of spots) seats.push({position: new THREE.Vector3(x, 0, z), facing: facingCenter(x, z)});
    } else {
      const perSide = Math.ceil(data.capacity / 2);
      const length = 0.65 * perSide + 0.3;
      for (let i = 0; i < data.capacity; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const j = Math.floor(i / 2);
        const x = -length / 2 + (length * (j + 0.5)) / perSide;
        const z = side * 0.88;
        seats.push({position: new THREE.Vector3(x, 0, z), facing: facingCenter(0, z)});
      }
    }
    return seats;
  }

  private refreshTable(entry: TableEntry): void {
    const {data} = entry;
    entry.ringMaterial.color.setHex(STATUS_COLORS[data.status]);
    this.refreshHighlight(entry);
    this.renderLabel(entry);

    // Convives : un avatar par personne installée, sur les premières chaises.
    const wanted = data.status === 'occupied' ? Math.min(data.guests, entry.seats.length) : 0;
    const alive = entry.avatars.filter((a) => a.target > 0);
    for (let i = alive.length; i < wanted; i++) {
      const avatar = this.createGuest(entry, i);
      entry.avatars.push(avatar);
      alive.push(avatar);
    }
    for (let i = wanted; i < alive.length; i++) {
      alive[i].target = 0;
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

  // ------------------------------------------------------------ Personnages

  private createGuest(entry: TableEntry, index: number): Avatar {
    const seat = entry.seats[index];
    const bar = entry.data.zone === 'bar';
    const group = new THREE.Group();
    const person = new THREE.Group();
    const seed = entry.data.number * 7 + index * 3;
    const shirt = this.material(`shirt-${seed % SHIRT_COLORS.length}`, () => new THREE.MeshStandardMaterial({color: SHIRT_COLORS[seed % SHIRT_COLORS.length], roughness: 0.8}));
    const skin = this.material(`skin-${seed % SKIN_COLORS.length}`, () => new THREE.MeshStandardMaterial({color: SKIN_COLORS[seed % SKIN_COLORS.length], roughness: 0.7}));
    const body = new THREE.Mesh(this.geometry('guest-body', () => new THREE.CapsuleGeometry(0.17, 0.3, 4, 12)), shirt);
    const head = new THREE.Mesh(this.geometry('guest-head', () => new THREE.SphereGeometry(0.13, 18, 14)), skin);
    head.position.y = 0.45;
    body.castShadow = head.castShadow = true;
    person.add(body, head);
    person.position.y = 0.83;
    group.add(person);
    // Assis légèrement vers l'arrière de la chaise, face à la table.
    const back = new THREE.Vector3(0, 0, 0.06).applyAxisAngle(new THREE.Vector3(0, 1, 0), seat.facing);
    group.position.copy(seat.position).add(back);
    group.position.y = bar ? 0.3 : 0;
    group.rotation.y = seat.facing;
    group.userData['table'] = entry.data.number;
    group.traverse((o) => (o.userData['table'] = entry.data.number));
    group.scale.setScalar(this.options.reducedMotion ? 1 : 0.0001);
    entry.group.add(group);
    return {group, scale: this.options.reducedMotion ? 1 : 0, target: 1, phase: seed};
  }

  private buildWaiters(): void {
    const homes = [new THREE.Vector3(-1.4, 0, KITCHEN_Z), new THREE.Vector3(1.8, 0, KITCHEN_Z)];
    const shirt = new THREE.MeshStandardMaterial({color: 0xf7f4ef, roughness: 0.7});
    const apron = new THREE.MeshStandardMaterial({color: 0x2b2522, roughness: 0.8});
    const skin = new THREE.MeshStandardMaterial({color: 0xd9a47c, roughness: 0.7});
    const trayMat = new THREE.MeshStandardMaterial({color: 0xc9ccd1, metalness: 0.7, roughness: 0.3});
    homes.forEach((home, i) => {
      const group = new THREE.Group();
      const body = new THREE.Group();
      const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.12, 0.8, 12), apron);
      legs.position.y = 0.4;
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.42, 4, 12), shirt);
      torso.position.y = 1.16;
      const apronFront = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.5, 0.04), apron);
      apronFront.position.set(0, 0.95, 0.17);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 18, 14), skin);
      head.position.y = 1.67;
      const tray = new THREE.Group();
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.02, 24), trayMat);
      const food = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), new THREE.MeshStandardMaterial({color: 0xd08a3a, roughness: 0.6}));
      food.position.y = 0.06;
      tray.add(plate, food);
      tray.position.set(0.28, 1.25, 0.22);
      tray.visible = false;
      body.add(legs, torso, apronFront, head, tray);
      body.traverse((o) => (o.castShadow = true));
      group.add(body);
      group.position.copy(home);
      group.rotation.y = Math.PI;
      this.scene.add(group);
      this.waiters.push({group, tray, home: home.clone(), path: [], pauseUntil: 0, busy: false, queue: [], walkPhase: i});
    });
  }

  /** Trajet par les allées : passe → allée centrale → (terrasse | bar | rangée) → table. */
  private routeTo(table: TableVisual): THREE.Vector3[] {
    const p = (x: number, z: number) => new THREE.Vector3(x, 0, z);
    const route = [p(CORRIDOR_X, KITCHEN_Z), p(CORRIDOR_X, AISLE_Z)];
    if (table.zone === 'terrasse') {
      route.push(p(TERRACE_GATE_X, AISLE_Z), p(TERRACE_GATE_X, TERRACE_LANE_Z), p(table.x, TERRACE_LANE_Z));
    } else if (table.zone === 'bar') {
      route.push(p(6.9, AISLE_Z), p(6.9, table.z));
    } else {
      route.push(p(table.x, AISLE_Z));
    }
    return route;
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
      new THREE.MeshStandardMaterial({map: rooftop ? tileTexture(11, 8) : parquetTexture(6, 4.5), roughness: rooftop ? 0.9 : 0.75}),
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
      const windowMat = new THREE.MeshStandardMaterial({color: 0xa8c4dc, emissive: 0x5d7fa0, emissiveIntensity: 0.25, roughness: 0.2});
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
    const sun = new THREE.DirectionalLight(0xfff0dc, 2.1);
    sun.position.set(-9, 18, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
    const cam = sun.shadow.camera;
    cam.left = -14;
    cam.right = 14;
    cam.top = 12;
    cam.bottom = -12;
    cam.near = 1;
    cam.far = 50;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);
    // Lumière chaude des suspensions au-dessus de la salle.
    const warm = new THREE.PointLight(0xffb36b, 18, 14, 1.6);
    warm.position.set(0, 4, -1.5);
    this.scene.add(warm);
  }

  private buildRoom(): void {
    const indoorDepth = ROOM.terraceZ - ROOM.minZ;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM.maxX - ROOM.minX, indoorDepth),
      new THREE.MeshStandardMaterial({map: parquetTexture(6, 3.5), roughness: 0.75}),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.z = ROOM.minZ + indoorDepth / 2;
    floor.receiveShadow = true;

    const terraceDepth = ROOM.maxZ - ROOM.terraceZ;
    const terrace = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM.maxX - ROOM.minX, terraceDepth),
      new THREE.MeshStandardMaterial({map: tileTexture(11, 2.3), roughness: 0.9}),
    );
    terrace.rotation.x = -Math.PI / 2;
    terrace.position.set(0, -0.005, ROOM.terraceZ + terraceDepth / 2);
    terrace.receiveShadow = true;

    const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 48), this.groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    this.scene.add(ground, floor, terrace);

    const wall = new THREE.MeshStandardMaterial({color: 0xefe3d3, roughness: 0.95});
    const wainscot = new THREE.MeshStandardMaterial({color: 0x7c4f37, roughness: 0.7});
    const addBox = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
      return m;
    };
    // Murs du fond et de gauche (les côtés ouverts laissent voir la salle).
    addBox(22, 3, 0.2, 0, 1.5, ROOM.minZ - 0.1, wall);
    addBox(22, 0.9, 0.06, 0, 0.45, ROOM.minZ + 0.03, wainscot);
    addBox(0.2, 3, indoorDepth, ROOM.minX - 0.1, 1.5, ROOM.minZ + indoorDepth / 2, wall);
    addBox(0.06, 0.9, indoorDepth, ROOM.minX + 0.03, 0.45, ROOM.minZ + indoorDepth / 2, wainscot);
    addBox(0.2, 1.1, indoorDepth, ROOM.maxX + 0.1, 0.55, ROOM.minZ + indoorDepth / 2, wall);

    // Cuisine : passe en inox, lampes chauffantes et zone de préparation.
    const steel = new THREE.MeshStandardMaterial({color: 0xbfc4c9, metalness: 0.75, roughness: 0.3});
    addBox(6.4, 1.05, 0.75, 0.2, 0.525, -6.35, steel);
    addBox(6.4, 0.04, 0.9, 0.2, 1.07, -6.35, new THREE.MeshStandardMaterial({color: 0xe5e7ea, metalness: 0.8, roughness: 0.2}));
    const kitchenFloor = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.5), new THREE.MeshStandardMaterial({map: tileTexture(6, 1), roughness: 0.8}));
    kitchenFloor.rotation.x = -Math.PI / 2;
    kitchenFloor.position.set(0.2, 0.004, -7.2);
    kitchenFloor.receiveShadow = true;
    this.scene.add(kitchenFloor);
    for (const x of [-2.2, 0.2, 2.6]) {
      const lamp = addBox(0.5, 0.12, 0.3, x, 2.1, -6.35, new THREE.MeshStandardMaterial({color: 0x2b2522, roughness: 0.5}));
      lamp.castShadow = false;
      const glow = new THREE.PointLight(0xff9a4a, 4, 3, 2);
      glow.position.set(x, 1.8, -6.35);
      this.scene.add(glow);
    }

    // Bar : comptoir le long du mur de droite, étagère à bouteilles.
    const barWood = new THREE.MeshStandardMaterial({color: 0x5a3826, roughness: 0.5});
    addBox(0.8, 1.1, 6.8, 10.1, 0.55, -2.6, barWood);
    addBox(1.0, 0.06, 7.0, 10.1, 1.13, -2.6, new THREE.MeshStandardMaterial({color: 0x2e2420, roughness: 0.25, metalness: 0.2}));
    const bottles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.05, 0.32, 10), new THREE.MeshStandardMaterial({roughness: 0.15, metalness: 0.1}), 36);
    const m = new THREE.Matrix4();
    const bottleColors = [0x2f6b3c, 0x7a2e2a, 0xc8a24a, 0x3a4f7a, 0x8a8f96];
    for (let i = 0; i < 36; i++) {
      m.makeTranslation(10.85, 1.45 + Math.floor(i / 18) * 0.45, -5.6 + (i % 18) * 0.34);
      bottles.setMatrixAt(i, m);
      bottles.setColorAt(i, new THREE.Color(bottleColors[i % bottleColors.length]));
    }
    this.scene.add(bottles);
    addBox(0.25, 0.04, 6.4, 10.85, 1.28, -2.6, barWood);
    addBox(0.25, 0.04, 6.4, 10.85, 1.73, -2.6, barWood);

    // Jardinières séparant la terrasse, avec un passage face à l'allée.
    const planter = new THREE.MeshStandardMaterial({color: 0x8b6b4f, roughness: 0.9});
    const leaves = new THREE.MeshStandardMaterial({color: 0x4f7d4a, roughness: 0.9});
    const segments: [number, number][] = [[-10.6, -4.6], [-3.0, 5.2]];
    for (const [from, to] of segments) {
      addBox(to - from, 0.45, 0.45, (from + to) / 2, 0.225, ROOM.terraceZ, planter);
      for (let x = from + 0.4; x < to; x += 0.75) {
        const bush = new THREE.Mesh(this.geometry('bush', () => new THREE.IcosahedronGeometry(0.32, 1)), leaves);
        bush.position.set(x, 0.62, ROOM.terraceZ);
        bush.castShadow = true;
        this.scene.add(bush);
      }
    }
    // Plantes en pot dans les coins.
    for (const [x, z] of [[-10.3, -7.3], [-10.3, 2.6], [6.5, -7.3]]) {
      addBox(0.5, 0.5, 0.5, x, 0.25, z, planter);
      const plant = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.4, 8), leaves);
      plant.position.set(x, 1.2, z);
      plant.castShadow = true;
      this.scene.add(plant);
    }

    // Repères de zones.
    const zoneLabel = (text: string, x: number, z: number, y = 0.05) => {
      const el = document.createElement('div');
      el.className = 'zone-label';
      el.textContent = text;
      const obj = new CSS2DObject(el);
      obj.position.set(x, y, z);
      this.scene.add(obj);
    };
    zoneLabel('Cuisine · passe', 0.2, -7.4, 1.5);
    zoneLabel('Bar', 10.1, 1.6, 1.5);
    zoneLabel('Salle', -9, -6.8);
    zoneLabel('Terrasse', -9, 7.3);
    zoneLabel('Entrée', 8.3, 7.4);
  }

  private createChair(): THREE.Group {
    const wood = this.material('chair', () => new THREE.MeshStandardMaterial({color: 0x7a4f35, roughness: 0.6}));
    const chair = new THREE.Group();
    const seat = new THREE.Mesh(this.geometry('chair-seat', () => new THREE.BoxGeometry(0.42, 0.05, 0.42)), wood);
    seat.position.y = 0.46;
    const back = new THREE.Mesh(this.geometry('chair-back', () => new THREE.BoxGeometry(0.42, 0.42, 0.05)), wood);
    back.position.set(0, 0.7, 0.19);
    chair.add(seat, back);
    const leg = this.geometry('chair-leg', () => new THREE.BoxGeometry(0.04, 0.46, 0.04));
    for (const [x, z] of [[0.17, 0.17], [0.17, -0.17], [-0.17, 0.17], [-0.17, -0.17]]) {
      const l = new THREE.Mesh(leg, wood);
      l.position.set(x, 0.23, z);
      chair.add(l);
    }
    chair.traverse((o) => (o.castShadow = o.receiveShadow = true));
    return chair;
  }

  private createStool(): THREE.Group {
    const metal = this.material('stool-metal', () => new THREE.MeshStandardMaterial({color: 0x2b2522, metalness: 0.6, roughness: 0.4}));
    const leather = this.material('stool-seat', () => new THREE.MeshStandardMaterial({color: 0x8a3b2a, roughness: 0.6}));
    const stool = new THREE.Group();
    const seat = new THREE.Mesh(this.geometry('stool-seat', () => new THREE.CylinderGeometry(0.19, 0.19, 0.07, 20)), leather);
    seat.position.y = 0.76;
    const leg = new THREE.Mesh(this.geometry('stool-leg', () => new THREE.CylinderGeometry(0.035, 0.035, 0.74, 10)), metal);
    leg.position.y = 0.37;
    const foot = new THREE.Mesh(this.geometry('stool-foot', () => new THREE.CylinderGeometry(0.2, 0.22, 0.03, 20)), metal);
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
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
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
