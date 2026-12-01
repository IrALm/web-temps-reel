import * as THREE from 'three';
import {NavGrid} from './floor-nav';

const v = (x: number, z: number) => new THREE.Vector3(x, 0, z);
const dist = (a: THREE.Vector3, b: THREE.Vector3) => Math.hypot(a.x - b.x, a.z - b.z);

/** Vérifie qu'aucun segment du trajet (départ compris) ne traverse la zone interdite. */
function crosses(from: THREE.Vector3, path: THREE.Vector3[], inside: (x: number, z: number) => boolean): boolean {
  const points = [from, ...path];
  for (let k = 1; k < points.length; k++) {
    const [a, b] = [points[k - 1], points[k]];
    for (let s = 0; s <= 50; s++) {
      const t = s / 50;
      if (inside(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return true;
    }
  }
  return false;
}

describe('NavGrid (déplacements des personnages en salle)', () => {
  let grid: NavGrid;

  beforeEach(() => {
    grid = new NavGrid(-5, -5, 5, 5);
  });

  it('va en ligne droite dans une salle vide (trajet lissé en un seul point)', () => {
    const path = grid.findPath(v(-3.1, 0.1), v(3.1, 0.1));

    expect(path).toHaveLength(1);
    expect(dist(path[0], v(3.1, 0.1))).toBeLessThan(0.15);
  });

  // Le lissage vérifie la ligne droite tous les 10 cm : il peut rogner de
  // quelques centimètres le coin de la zone bloquée. La marge par défaut
  // (pad = 20 cm) absorbe cet écart, d'où ces tests avec la marge réelle.
  it('contourne un mur sans le traverser', () => {
    // Mur x ∈ [-0.2, 0.2], z ∈ [-3, 3], avec la marge par défaut.
    grid.blockRect(0, 0, 0.4, 6);
    const from = v(-2, 0);

    const path = grid.findPath(from, v(2, 0));

    expect(path.length).toBeGreaterThanOrEqual(2);
    expect(dist(path.at(-1)!, v(2, 0))).toBeLessThan(0.2);
    expect(crosses(from, path, (x, z) => Math.abs(x) < 0.2 && Math.abs(z) < 3)).toBe(false);
    expect(path.some((p) => Math.abs(p.z) >= 3)).toBe(true);
  });

  it("s'arrête au bord d'une table quand la destination est la table elle-même", () => {
    grid.blockCircle(2, 0, 0.6);

    const path = grid.findPath(v(-2, 0), v(2, 0));
    const end = path.at(-1)!;

    expect(dist(end, v(2, 0))).toBeGreaterThan(0.6);
    expect(dist(end, v(2, 0))).toBeLessThan(1);
  });

  it('va directement à la destination si elle est inatteignable (pièce fermée)', () => {
    grid.blockRect(3, 2, 2.4, 0.2, 0, 0.1);
    grid.blockRect(3, 4, 2.4, 0.2, 0, 0.1);
    grid.blockRect(2, 3, 0.2, 2.4, 0, 0.1);
    grid.blockRect(4, 3, 0.2, 2.4, 0, 0.1);
    const to = v(3, 3);

    const path = grid.findPath(v(-3, -3), to);

    expect(path).toHaveLength(1);
    expect(path[0].equals(to)).toBe(true);
    expect(path[0]).not.toBe(to); // une copie, pas la référence de l'appelant
  });

  it('renvoie la case courante si départ et arrivée sont confondus', () => {
    const path = grid.findPath(v(0.1, 0.1), v(0.15, 0.12));

    expect(path).toHaveLength(1);
    expect(dist(path[0], v(0.1, 0.1))).toBeLessThan(0.15);
  });

  it('respecte la rotation des obstacles', () => {
    // Mur long de 6 m tourné de 90° : il barre l'axe x au lieu de l'axe z.
    grid.blockRect(0, 0, 6, 0.4, Math.PI / 2);
    const from = v(-2, 0);

    const path = grid.findPath(from, v(2, 0));

    expect(crosses(from, path, (x, z) => Math.abs(x) < 0.2 && Math.abs(z) < 3)).toBe(false);
  });

  it('clear() libère toute la salle', () => {
    grid.blockRect(0, 0, 0.4, 6, 0, 0);
    grid.clear();

    expect(grid.findPath(v(-2, 0.1), v(2, 0.1))).toHaveLength(1);
  });
});
