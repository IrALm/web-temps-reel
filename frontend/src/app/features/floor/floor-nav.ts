import * as THREE from 'three';

/**
 * Grille de circulation de la salle : cases bloquées (murs, comptoirs, tables,
 * chaises) et recherche de chemin A*. Les personnages contournent donc le
 * mobilier quel que soit le plan configuré, sans trajet écrit à la main.
 */
export class NavGrid {
  private readonly cell = 0.2;
  private readonly w: number;
  private readonly h: number;
  private readonly blocked: Uint8Array;

  constructor(
    private readonly minX: number,
    private readonly minZ: number,
    maxX: number,
    maxZ: number,
  ) {
    this.w = Math.ceil((maxX - minX) / this.cell);
    this.h = Math.ceil((maxZ - minZ) / this.cell);
    this.blocked = new Uint8Array(this.w * this.h);
  }

  clear(): void {
    this.blocked.fill(0);
  }

  /** Rectangle orienté (centre, largeur en x, profondeur en z, rotation y), élargi de `pad`. */
  blockRect(cx: number, cz: number, width: number, depth: number, rotation = 0, pad = 0.2): void {
    const hw = width / 2 + pad;
    const hd = depth / 2 + pad;
    const r = Math.hypot(hw, hd);
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    this.forCells(cx - r, cz - r, cx + r, cz + r, (x, z) => {
      const dx = x - cx;
      const dz = z - cz;
      // Repère local de l'objet : rotation inverse autour de y.
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      return Math.abs(lx) <= hw && Math.abs(lz) <= hd;
    });
  }

  blockCircle(cx: number, cz: number, radius: number): void {
    this.forCells(
      cx - radius,
      cz - radius,
      cx + radius,
      cz + radius,
      (x, z) => (x - cx) ** 2 + (z - cz) ** 2 <= radius * radius,
    );
  }

  /**
   * Chemin (points au sol, départ exclu) de `from` à la case libre la plus
   * proche de `to`. Si `to` est dans un obstacle (une table), on s'arrête au
   * bord, ce qui donne naturellement la place du serveur à côté de la table.
   */
  findPath(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[] {
    const start = this.nearestFree(...this.toCell(from.x, from.z));
    const goal = this.nearestFree(...this.toCell(to.x, to.z));
    if (start === null || goal === null) return [to.clone()];
    if (start === goal) return [this.point(goal)];

    const n = this.w * this.h;
    const g = new Float32Array(n).fill(Number.POSITIVE_INFINITY);
    const came = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const heap = new MinHeap();
    const gi = goal % this.w;
    const gj = Math.floor(goal / this.w);
    const heuristic = (idx: number) => {
      const dx = Math.abs((idx % this.w) - gi);
      const dz = Math.abs(Math.floor(idx / this.w) - gj);
      return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
    };
    g[start] = 0;
    heap.push(start, heuristic(start));
    let found = false;
    while (heap.size > 0) {
      const cur = heap.pop();
      if (cur === goal) {
        found = true;
        break;
      }
      if (closed[cur]) continue;
      closed[cur] = 1;
      const ci = cur % this.w;
      const cj = Math.floor(cur / this.w);
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ni = ci + di;
          const nj = cj + dj;
          if (!this.free(ni, nj)) continue;
          // Pas de coupe en diagonale à travers un coin d'obstacle.
          if (di && dj && (!this.free(ci + di, cj) || !this.free(ci, cj + dj))) continue;
          const next = nj * this.w + ni;
          const cost = g[cur] + (di && dj ? Math.SQRT2 : 1);
          if (cost < g[next]) {
            g[next] = cost;
            came[next] = cur;
            heap.push(next, cost + heuristic(next));
          }
        }
      }
    }
    if (!found) return [to.clone()];

    const cells: number[] = [];
    for (let c = goal; c !== -1; c = came[c]) cells.push(c);
    cells.reverse();
    return this.smooth(cells.map((c) => this.point(c)));
  }

  // ------------------------------------------------------------ Interne

  private forCells(x0: number, z0: number, x1: number, z1: number, inside: (x: number, z: number) => boolean): void {
    const [i0, j0] = this.toCell(x0, z0);
    const [i1, j1] = this.toCell(x1, z1);
    for (let j = Math.max(0, j0); j <= Math.min(this.h - 1, j1); j++) {
      for (let i = Math.max(0, i0); i <= Math.min(this.w - 1, i1); i++) {
        const x = this.minX + (i + 0.5) * this.cell;
        const z = this.minZ + (j + 0.5) * this.cell;
        if (inside(x, z)) this.blocked[j * this.w + i] = 1;
      }
    }
  }

  private toCell(x: number, z: number): [number, number] {
    return [Math.floor((x - this.minX) / this.cell), Math.floor((z - this.minZ) / this.cell)];
  }

  private point(idx: number): THREE.Vector3 {
    return new THREE.Vector3(
      this.minX + ((idx % this.w) + 0.5) * this.cell,
      0,
      this.minZ + (Math.floor(idx / this.w) + 0.5) * this.cell,
    );
  }

  private free(i: number, j: number): boolean {
    return i >= 0 && j >= 0 && i < this.w && j < this.h && this.blocked[j * this.w + i] === 0;
  }

  /** Case libre la plus proche (parcours en largeur). */
  private nearestFree(i: number, j: number): number | null {
    i = Math.min(this.w - 1, Math.max(0, i));
    j = Math.min(this.h - 1, Math.max(0, j));
    if (this.free(i, j)) return j * this.w + i;
    const seen = new Uint8Array(this.w * this.h);
    const queue = [j * this.w + i];
    seen[queue[0]] = 1;
    for (let q = 0; q < queue.length && q < 20000; q++) {
      const cur = queue[q];
      const ci = cur % this.w;
      const cj = Math.floor(cur / this.w);
      for (const [di, dj] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const ni = ci + di;
        const nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= this.w || nj >= this.h) continue;
        const next = nj * this.w + ni;
        if (seen[next]) continue;
        if (this.blocked[next] === 0) return next;
        seen[next] = 1;
        queue.push(next);
      }
    }
    return null;
  }

  /** Lissage : on saute les points intermédiaires tant que la ligne droite reste libre. */
  private smooth(points: THREE.Vector3[]): THREE.Vector3[] {
    if (points.length <= 2) return points.slice(1);
    const out: THREE.Vector3[] = [];
    let anchor = points[0];
    for (let k = 2; k < points.length; k++) {
      if (!this.lineFree(anchor, points[k])) {
        anchor = points[k - 1];
        out.push(anchor);
      }
    }
    out.push(points[points.length - 1]);
    return out;
  }

  private lineFree(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.ceil(dist / (this.cell / 2));
    for (let s = 1; s < steps; s++) {
      const k = s / steps;
      if (!this.free(...this.toCell(a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k))) return false;
    }
    return true;
  }
}

/** Tas binaire minimal (file de priorité de l'A*). */
class MinHeap {
  private readonly items: number[] = [];
  private readonly keys: number[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: number, key: number): void {
    this.items.push(item);
    this.keys.push(key);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.keys[parent] <= this.keys[i]) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  pop(): number {
    const top = this.items[0];
    const lastItem = this.items.pop()!;
    const lastKey = this.keys.pop()!;
    if (this.items.length > 0) {
      this.items[0] = lastItem;
      this.keys[0] = lastKey;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < this.keys.length && this.keys[l] < this.keys[m]) m = l;
        if (r < this.keys.length && this.keys[r] < this.keys[m]) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }

  private swap(a: number, b: number): void {
    [this.items[a], this.items[b]] = [this.items[b], this.items[a]];
    [this.keys[a], this.keys[b]] = [this.keys[b], this.keys[a]];
  }
}
