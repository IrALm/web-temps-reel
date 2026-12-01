import * as THREE from 'three';

/**
 * Personnages de la salle (clients, serveurs, cuisiniers, barman) : un
 * modèle articulé simple (jambes, bras, tête) et les postures animées.
 */

/** Posture à l'arrêt ; la marche est gérée à part (elle prime sur la posture). */
export type Pose = 'stand' | 'sit' | 'eat' | 'notepad' | 'serve' | 'stir' | 'chop' | 'whisk' | 'pour';

export type Outfit = {
  top: number;
  bottom: number;
  skin: number;
  hair?: number;
  apron?: number;
  toque?: boolean;
};

export type Person = {
  root: THREE.Group;
  body: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  /** Points d'attache dans les mains (couteau, bouteille, fouet, carnet…). */
  handL: THREE.Group;
  handR: THREE.Group;
  /** Plateau porté à deux mains (service, débarrassage). */
  tray: THREE.Group;
  /** Carnet de commande (prise de commande). */
  pad: THREE.Group;
  phase: number;
};

/** Géométries et matériaux partagés fournis par la scène (un exemplaire GPU par forme / couleur). */
export type Kit = {
  geometry: (key: string, create: () => THREE.BufferGeometry) => THREE.BufferGeometry;
  color: (hex: number, roughness?: number, metalness?: number) => THREE.MeshStandardMaterial;
};

export function createPerson(kit: Kit, outfit: Outfit, phase = 0): Person {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = true;
    return m;
  };
  const top = kit.color(outfit.top, 0.8);
  const bottom = kit.color(outfit.bottom, 0.85);
  const skin = kit.color(outfit.skin, 0.7);
  const shoe = kit.color(0x26221f, 0.6);

  const legGeo = kit.geometry('p-leg', () => new THREE.CylinderGeometry(0.075, 0.065, 0.8, 10));
  const shoeGeo = kit.geometry('p-shoe', () => new THREE.BoxGeometry(0.11, 0.06, 0.2));
  const leg = (x: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.82, 0);
    pivot.add(mesh(legGeo, bottom, 0, -0.4, 0), mesh(shoeGeo, shoe, 0, -0.79, 0.04));
    body.add(pivot);
    return pivot;
  };
  const legL = leg(0.095);
  const legR = leg(-0.095);

  body.add(
    mesh(
      kit.geometry('p-hips', () => new THREE.CylinderGeometry(0.17, 0.16, 0.18, 12)),
      bottom,
      0,
      0.86,
      0,
    ),
  );
  const torso = mesh(
    kit.geometry('p-torso', () => new THREE.CapsuleGeometry(0.19, 0.34, 4, 12)),
    top,
    0,
    1.17,
    0,
  );
  torso.scale.set(1, 1, 0.75);
  body.add(torso);
  if (outfit.apron !== undefined) {
    body.add(
      mesh(
        kit.geometry('p-apron', () => new THREE.BoxGeometry(0.36, 0.62, 0.025)),
        kit.color(outfit.apron, 0.8),
        0,
        0.84,
        0.15,
      ),
    );
  }

  const armGeo = kit.geometry('p-arm', () => new THREE.CapsuleGeometry(0.055, 0.4, 4, 8));
  const handGeo = kit.geometry('p-hand', () => new THREE.SphereGeometry(0.055, 10, 8));
  const arm = (x: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 1.37, 0);
    pivot.add(mesh(armGeo, top, 0, -0.25, 0), mesh(handGeo, skin, 0, -0.52, 0));
    const hand = new THREE.Group();
    hand.position.y = -0.55;
    pivot.add(hand);
    body.add(pivot);
    return {pivot, hand};
  };
  const left = arm(0.26);
  const right = arm(-0.26);

  body.add(
    mesh(
      kit.geometry('p-head', () => new THREE.SphereGeometry(0.14, 18, 14)),
      skin,
      0,
      1.66,
      0,
    ),
  );
  if (outfit.hair !== undefined) {
    const hair = mesh(
      kit.geometry('p-hair', () => new THREE.SphereGeometry(0.148, 16, 10)),
      kit.color(outfit.hair, 0.9),
      0,
      1.71,
      -0.015,
    );
    hair.scale.set(1, 0.62, 1);
    body.add(hair);
  }
  if (outfit.toque) {
    const white = kit.color(0xf7f7f4, 0.8);
    body.add(
      mesh(
        kit.geometry('p-toque', () => new THREE.CylinderGeometry(0.13, 0.12, 0.2, 14)),
        white,
        0,
        1.86,
        0,
      ),
    );
    const puff = mesh(
      kit.geometry('p-puff', () => new THREE.SphereGeometry(0.16, 14, 10)),
      white,
      0,
      1.98,
      0,
    );
    puff.scale.set(1, 0.6, 1);
    body.add(puff);
  }

  // Plateau tenu devant soi : deux assiettes sous cloche.
  const tray = new THREE.Group();
  const metal = kit.color(0xc9ccd1, 0.3, 0.7);
  tray.add(
    mesh(
      kit.geometry('p-tray', () => new THREE.CylinderGeometry(0.27, 0.27, 0.02, 24)),
      metal,
      0,
      0,
      0,
    ),
  );
  for (const x of [-0.11, 0.11]) {
    tray.add(
      mesh(
        kit.geometry('p-plate', () => new THREE.CylinderGeometry(0.1, 0.08, 0.02, 18)),
        kit.color(0xf4f2ee, 0.4),
        x,
        0.02,
        0,
      ),
    );
    tray.add(
      mesh(
        kit.geometry('p-dome', () => new THREE.SphereGeometry(0.085, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2)),
        metal,
        x,
        0.03,
        0,
      ),
    );
  }
  tray.position.set(0, 1.2, 0.42);
  tray.visible = false;
  body.add(tray);

  const pad = new THREE.Group();
  pad.add(
    mesh(
      kit.geometry('p-pad', () => new THREE.BoxGeometry(0.13, 0.012, 0.18)),
      kit.color(0xfaf8f2, 0.9),
      0,
      0,
      0.05,
    ),
  );
  pad.visible = false;
  left.hand.add(pad);

  return {
    root,
    body,
    legL,
    legR,
    armL: left.pivot,
    armR: right.pivot,
    handL: left.hand,
    handR: right.hand,
    tray,
    pad,
    phase,
  };
}

/**
 * Applique la posture du moment. Rotation x négative d'un membre = vers
 * l'avant (le personnage regarde vers +z dans son repère).
 */
export function animatePerson(
  p: Person,
  pose: Pose,
  walking: boolean,
  carrying: boolean,
  t: number,
  walkPhase: number,
): void {
  let legL = 0;
  let legR = 0;
  let armL = 0;
  let armR = 0;
  let spreadL = 0.06;
  let spreadR = -0.06;
  let bob = 0;
  if (walking) {
    const s = Math.sin(walkPhase);
    legL = s * 0.5;
    legR = -s * 0.5;
    armL = -s * 0.4;
    armR = s * 0.4;
    bob = Math.abs(Math.cos(walkPhase)) * 0.03;
  } else {
    switch (pose) {
      case 'sit':
      case 'eat':
        legL = legR = -1.35;
        armL = armR = -0.55;
        if (pose === 'eat') armR = -0.6 - Math.max(0, Math.sin(t * 1.7 + p.phase)) * 0.8;
        bob = Math.sin(t * 1.3 + p.phase) * 0.008;
        break;
      case 'notepad':
        armL = -1.15;
        armR = -0.95 + Math.sin(t * 10) * 0.06;
        spreadR = -0.2;
        break;
      case 'serve':
        armL = armR = -0.85;
        break;
      case 'stir':
        armR = -0.95 + Math.sin(t * 5) * 0.15;
        spreadR = -0.1 + Math.cos(t * 5) * 0.25;
        armL = -0.75;
        break;
      case 'chop':
        armR = -0.8 - Math.abs(Math.sin(t * 9)) * 0.35;
        armL = -0.75;
        break;
      case 'whisk':
        armR = -0.9 + Math.sin(t * 14) * 0.1;
        spreadR = Math.cos(t * 14) * 0.18;
        armL = -0.7;
        break;
      case 'pour':
        armR = -1.25 + Math.sin(t * 1.5) * 0.12;
        spreadR = -0.35;
        armL = -0.75;
        break;
      default:
        armL = Math.sin(t * 1.1 + p.phase) * 0.04;
        armR = -armL;
    }
  }
  if (carrying) {
    armL = armR = -1.25;
    spreadL = 0.2;
    spreadR = -0.2;
  }
  p.tray.visible = carrying;
  p.pad.visible = !walking && pose === 'notepad';
  p.legL.rotation.x = legL;
  p.legR.rotation.x = legR;
  p.armL.rotation.x = armL;
  p.armR.rotation.x = armR;
  p.armL.rotation.z = spreadL;
  p.armR.rotation.z = spreadR;
  p.body.position.y = bob;
}
