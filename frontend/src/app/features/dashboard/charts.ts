import {
  Component,
  Directive,
  ElementRef,
  OnDestroy,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

/**
 * Graphiques SVG du tableau de bord, sans bibliothèque : courbe (avec
 * réticule), colonnes, anneau, carte de chaleur. Règles communes : traits
 * fins, grille discrète, un seul axe, infobulle au survol ET au clavier,
 * libellés directs pour ne jamais dépendre de la couleur seule.
 */

/** Largeur réelle de l'élément, suivie au redimensionnement. */
@Directive()
abstract class Measured implements OnDestroy {
  protected readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly width = signal(600);
  private observer: ResizeObserver | null = null;

  constructor() {
    afterNextRender(() => {
      const el = this.host.nativeElement;
      this.width.set(el.clientWidth || 600);
      this.observer = new ResizeObserver(() => this.width.set(el.clientWidth || 600));
      this.observer.observe(el);
    });
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
  }
}

/** Maximum « rond » pour l'axe (1, 2, 2,5, 5 × 10ⁿ). */
function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

export type LineSeries = {name: string; values: (number | null)[]; color: string; dashed?: boolean; area?: boolean};

// ------------------------------------------------------------ Courbe

@Component({
  selector: 'app-line-chart',
  template: `
    @let g = geo();
    <svg
      [attr.width]="g.w"
      [attr.height]="height()"
      role="img"
      [attr.aria-label]="label()"
      tabindex="0"
      (pointermove)="onMove($event)"
      (pointerleave)="hover.set(null)"
      (keydown)="onKey($event)"
      (blur)="hover.set(null)"
    >
      @for (t of g.ticks; track t.v) {
        <line class="grid" [attr.x1]="g.left" [attr.x2]="g.w - g.right" [attr.y1]="t.y" [attr.y2]="t.y" />
        <text class="tick" [attr.x]="g.left - 8" [attr.y]="t.y + 4" text-anchor="end">{{ format()(t.v) }}</text>
      }
      @for (l of g.xLabels; track l.i) {
        <text class="tick" [attr.x]="l.x" [attr.y]="height() - 6" text-anchor="middle">{{ l.text }}</text>
      }
      @for (s of g.paths; track s.name) {
        @if (s.area) {
          <path class="area" [attr.d]="s.area" [style.fill]="s.color" />
        }
        <path class="line" [attr.d]="s.d" [style.stroke]="s.color" [class.dashed]="s.dashed" />
      }
      @if (g.end; as e) {
        <circle class="end-dot" [attr.cx]="e.x" [attr.cy]="e.y" r="5" [style.fill]="e.color" />
      }
      @if (hover() !== null) {
        @let hx = g.x(hover()!);
        <line class="cross" [attr.x1]="hx" [attr.x2]="hx" [attr.y1]="g.top" [attr.y2]="height() - g.bottom" />
        @for (s of series(); track s.name) {
          @if (s.values[hover()!] !== null && s.values[hover()!] !== undefined) {
            <circle class="dot" [attr.cx]="hx" [attr.cy]="g.y(s.values[hover()!]!)" r="5" [style.fill]="s.color" />
          }
        }
      }
    </svg>
    @if (hover() !== null) {
      @let i = hover()!;
      <div class="tip" [style.left.px]="g.x(i)" [class.flip]="g.x(i) > g.w * 0.65">
        <span class="tip-t">{{ labels()[i] }}</span>
        @for (s of series(); track s.name) {
          <span class="tip-r">
            <i [style.background]="s.color" [class.dashed]="s.dashed"></i>
            <b>{{ s.values[i] === null ? '—' : format()(s.values[i]!) }}</b> {{ s.name }}
          </span>
        }
      </div>
    }
  `,
  styleUrl: './charts.css',
  host: {class: 'chart'},
})
export class LineChartComponent extends Measured {
  readonly labels = input.required<string[]>();
  readonly series = input.required<LineSeries[]>();
  readonly format = input<(n: number) => string>((n) => String(Math.round(n)));
  readonly height = input(240);
  readonly label = input('Graphique');
  protected readonly hover = signal<number | null>(null);

  protected readonly geo = computed(() => {
    const w = this.width();
    const h = this.height();
    const left = 56;
    const right = 16;
    const top = 14;
    const bottom = 26;
    const n = this.labels().length;
    const max = niceMax(Math.max(0, ...this.series().flatMap((s) => s.values.filter((v): v is number => v !== null))));
    const x = (i: number) => left + (n <= 1 ? 0 : (i * (w - left - right)) / (n - 1));
    const y = (v: number) => top + (1 - v / max) * (h - top - bottom);
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((k) => ({v: max * k, y: y(max * k)}));
    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((w - left - right) / 54))));
    const xLabels = this.labels()
      .map((text, i) => ({i, text, x: x(i)}))
      .filter((l) => l.i % every === 0 || l.i === n - 1);
    const paths = this.series().map((s) => {
      let d = '';
      let first: number | null = null;
      let last: number | null = null;
      s.values.forEach((v, i) => {
        if (v === null) return;
        d += `${first === null ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
        if (first === null) first = i;
        last = i;
      });
      const area =
        s.area && first !== null && last !== null
          ? `${d}L${x(last).toFixed(1)},${y(0)}L${x(first).toFixed(1)},${y(0)}Z`
          : null;
      return {name: s.name, color: s.color, dashed: !!s.dashed, d, area};
    });
    // Point final de la première série (« où on en est maintenant »).
    const main = this.series()[0];
    let end: {x: number; y: number; color: string} | null = null;
    if (main) {
      for (let i = main.values.length - 1; i >= 0; i--) {
        const v = main.values[i];
        if (v !== null) {
          end = {x: x(i), y: y(v), color: main.color};
          break;
        }
      }
    }
    return {w, left, right, top, bottom, x, y, ticks, xLabels, paths, end, n};
  });

  protected onMove(e: PointerEvent): void {
    const g = this.geo();
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    const px = e.clientX - rect.left;
    const step = g.n <= 1 ? 1 : (g.w - g.left - g.right) / (g.n - 1);
    this.hover.set(Math.min(g.n - 1, Math.max(0, Math.round((px - g.left) / step))));
  }

  protected onKey(e: KeyboardEvent): void {
    const n = this.labels().length;
    const cur = this.hover() ?? -1;
    if (e.key === 'ArrowRight') this.hover.set(Math.min(n - 1, cur + 1));
    else if (e.key === 'ArrowLeft') this.hover.set(Math.max(0, cur < 0 ? n - 1 : cur - 1));
    else if (e.key === 'Escape') this.hover.set(null);
    else return;
    e.preventDefault();
  }
}

// ------------------------------------------------------------ Colonnes

@Component({
  selector: 'app-bar-chart',
  template: `
    @let g = geo();
    <svg [attr.width]="g.w" [attr.height]="height()" role="img" [attr.aria-label]="label()">
      @for (t of g.ticks; track t.v) {
        <line class="grid" [attr.x1]="g.left" [attr.x2]="g.w - 8" [attr.y1]="t.y" [attr.y2]="t.y" />
        <text class="tick" [attr.x]="g.left - 8" [attr.y]="t.y + 4" text-anchor="end">{{ format()(t.v) }}</text>
      }
      @for (b of g.bars; track b.i) {
        <g
          class="bar-hit"
          tabindex="0"
          role="img"
          [attr.aria-label]="labels()[b.i] + ' : ' + format()(values()[b.i])"
          (pointerenter)="hover.set(b.i)"
          (pointerleave)="hover.set(null)"
          (focus)="hover.set(b.i)"
          (blur)="hover.set(null)"
        >
          <rect
            class="hit"
            [attr.x]="b.x - g.gap / 2"
            [attr.y]="g.top"
            [attr.width]="b.w + g.gap"
            [attr.height]="height() - g.top - g.bottom"
          />
          <path
            class="bar"
            [attr.d]="b.d"
            [style.fill]="b.i === highlight() ? color() : muted()"
            [class.on]="hover() === b.i"
          />
        </g>
        @if (b.showLabel) {
          <text class="tick" [attr.x]="b.x + b.w / 2" [attr.y]="height() - 6" text-anchor="middle">
            {{ labels()[b.i] }}
          </text>
        }
      }
      @if (highlight() !== null && g.bars[highlight()!]; as hb) {
        <text class="peak" [attr.x]="hb.x + hb.w / 2" [attr.y]="hb.top - 8" text-anchor="middle">
          {{ peakLabel() }}
        </text>
      }
    </svg>
    @if (hover() !== null) {
      @let b = g.bars[hover()!];
      <div class="tip" [style.left.px]="b.x + b.w / 2" [class.flip]="b.x > g.w * 0.65">
        <span class="tip-t">{{ labels()[hover()!] }}</span>
        <span class="tip-r"
          ><b>{{ format()(values()[hover()!]) }}</b> {{ unit() }}</span
        >
      </div>
    }
  `,
  styleUrl: './charts.css',
  host: {class: 'chart'},
})
export class BarChartComponent extends Measured {
  readonly labels = input.required<string[]>();
  readonly values = input.required<number[]>();
  /** Colonne mise en avant (le pic) : couleur pleine, les autres en teinte atténuée. */
  readonly highlight = input<number | null>(null);
  readonly peakLabel = input('');
  readonly color = input('var(--series-1)');
  readonly muted = input('color-mix(in oklch, var(--series-1) 45%, var(--surface))');
  readonly unit = input('');
  readonly format = input<(n: number) => string>((n) => String(Math.round(n)));
  readonly height = input(220);
  readonly label = input('Graphique');
  protected readonly hover = signal<number | null>(null);

  protected readonly geo = computed(() => {
    const w = this.width();
    const h = this.height();
    const left = 40;
    const top = 26;
    const bottom = 26;
    const n = this.values().length;
    const max = niceMax(Math.max(0, ...this.values()));
    const slot = (w - left - 8) / Math.max(1, n);
    const gap = Math.max(2, Math.min(10, slot * 0.25));
    const bw = Math.max(2, slot - gap);
    const y = (v: number) => top + (1 - v / max) * (h - top - bottom);
    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((w - left) / 40))));
    const bars = this.values().map((v, i) => {
      const x = left + i * slot + gap / 2;
      const yTop = y(v);
      const base = y(0);
      const r = Math.min(4, bw / 2, base - yTop);
      // Coins arrondis en haut seulement, ancrés sur la ligne de base.
      const d =
        base - yTop < 0.5
          ? ''
          : `M${x},${base}V${yTop + r}Q${x},${yTop} ${x + r},${yTop}H${x + bw - r}Q${x + bw},${yTop} ${x + bw},${yTop + r}V${base}Z`;
      return {i, x, w: bw, top: yTop, d, showLabel: i % every === 0};
    });
    const ticks = [0, 0.5, 1].map((k) => ({v: max * k, y: y(max * k)}));
    return {w, left, top, bottom, gap, bars, ticks};
  });
}

// ------------------------------------------------------------ Anneau

export type DonutSegment = {name: string; value: number; color: string};

@Component({
  selector: 'app-donut-chart',
  template: `
    @let g = geo();
    <div class="donut-wrap">
      <svg
        [attr.width]="size()"
        [attr.height]="size()"
        [attr.viewBox]="'0 0 ' + size() + ' ' + size()"
        role="img"
        [attr.aria-label]="label()"
      >
        @for (s of g.arcs; track s.name) {
          <path
            class="arc"
            [attr.d]="s.d"
            [style.fill]="s.color"
            [class.dim]="active() !== null && active() !== s.name"
            tabindex="0"
            role="button"
            [attr.aria-pressed]="active() === s.name"
            [attr.aria-label]="s.name + ' : ' + format()(s.value) + ', ' + s.pct + ' %'"
            (pointerenter)="hover.set(s.name)"
            (pointerleave)="hover.set(null)"
            (focus)="hover.set(s.name)"
            (blur)="hover.set(null)"
            (click)="toggle(s.name)"
            (keydown.enter)="toggle(s.name)"
            (keydown.space)="toggle(s.name); $event.preventDefault()"
          />
        }
        @let seg = shownSegment();
        <text class="donut-v" [attr.x]="size() / 2" [attr.y]="size() / 2 + 2" text-anchor="middle">
          {{ seg ? seg.pct + ' %' : format()(g.total) }}
        </text>
        <text class="donut-l" [attr.x]="size() / 2" [attr.y]="size() / 2 + 24" text-anchor="middle">
          {{ seg ? seg.name : centerLabel() }}
        </text>
      </svg>
      <ul class="legend">
        @for (s of g.arcs; track s.name) {
          <li [class.dim]="active() !== null && active() !== s.name">
            <button type="button" [attr.aria-pressed]="active() === s.name" (click)="toggle(s.name)">
              <i [style.background]="s.color"></i>
              <span class="lg-n">{{ s.name }}</span>
              <b class="num">{{ s.pct }} %</b>
              <span class="lg-v num">{{ format()(s.value) }}</span>
            </button>
          </li>
        }
      </ul>
    </div>
  `,
  styleUrl: './charts.css',
  host: {class: 'chart donut'},
})
export class DonutChartComponent {
  readonly segments = input.required<DonutSegment[]>();
  readonly format = input<(n: number) => string>((n) => String(Math.round(n)));
  readonly centerLabel = input('Total');
  readonly label = input('Répartition');
  readonly size = input(220);
  readonly active = input<string | null>(null);
  readonly activeChange = output<string | null>();
  protected readonly hover = signal<string | null>(null);

  protected toggle(name: string): void {
    this.activeChange.emit(this.active() === name ? null : name);
  }

  /** Part affichée au centre : celle survolée, sinon celle sélectionnée. */
  protected readonly shownSegment = computed(() => {
    const name = this.hover() ?? this.active();
    return this.geo().arcs.find((a) => a.name === name) ?? null;
  });

  protected readonly geo = computed(() => {
    const size = this.size();
    const c = size / 2;
    const ro = c - 4;
    const ri = ro * 0.62;
    const total = this.segments().reduce((s, x) => s + x.value, 0);
    let a0 = -Math.PI / 2;
    const pt = (r: number, a: number) => `${(c + r * Math.cos(a)).toFixed(2)},${(c + r * Math.sin(a)).toFixed(2)}`;
    const arcs = this.segments()
      .filter((s) => s.value > 0)
      .map((s) => {
        const sweep = total ? (s.value / total) * Math.PI * 2 : 0;
        // Fin espace de séparation (couleur de la surface) entre deux parts.
        const pad = Math.min(0.02, sweep / 4);
        const a1 = a0 + pad;
        const a2 = a0 + sweep - pad;
        const large = a2 - a1 > Math.PI ? 1 : 0;
        const d = `M${pt(ro, a1)}A${ro},${ro} 0 ${large} 1 ${pt(ro, a2)}L${pt(ri, a2)}A${ri},${ri} 0 ${large} 0 ${pt(ri, a1)}Z`;
        a0 += sweep;
        return {...s, d, pct: total ? Math.round((s.value / total) * 100) : 0};
      });
    return {arcs, total};
  });
}

// ------------------------------------------------------------ Carte de chaleur

@Component({
  selector: 'app-heatmap',
  template: `
    @let g = geo();
    <div
      class="heat"
      [style.grid-template-columns]="'42px repeat(' + cols().length + ', minmax(0, 1fr))'"
      role="table"
      [attr.aria-label]="label()"
    >
      <span role="columnheader"></span>
      @for (c of cols(); track c; let ci = $index) {
        <span class="heat-h" role="columnheader">{{ ci % g.every === 0 ? c : '' }}</span>
      }
      @for (r of rows(); track r; let ri = $index) {
        <span class="heat-r" role="rowheader">{{ r }}</span>
        @for (v of values()[ri]; track $index; let ci = $index) {
          <span
            class="cell"
            role="cell"
            tabindex="0"
            [style.background]="g.color(v)"
            [attr.aria-label]="r + ' ' + cols()[ci] + ' : ' + format()(v)"
            (pointerenter)="hover.set({r: ri, c: ci})"
            (pointerleave)="hover.set(null)"
            (focus)="hover.set({r: ri, c: ci})"
            (blur)="hover.set(null)"
          >
            @if (hover()?.r === ri && hover()?.c === ci) {
              <span class="tip cell-tip">
                <span class="tip-t">{{ r }} · {{ cols()[ci] }}</span>
                <span class="tip-r"
                  ><b>{{ format()(v) }}</b> {{ unit() }}</span
                >
              </span>
            }
          </span>
        }
      }
    </div>
    <div class="heat-scale" aria-hidden="true"><span>Calme</span><i></i><span>Coup de feu</span></div>
  `,
  styleUrl: './charts.css',
  host: {class: 'chart heatmap'},
})
export class HeatmapComponent extends Measured {
  readonly rows = input.required<string[]>();
  readonly cols = input.required<string[]>();
  readonly values = input.required<number[][]>();
  readonly max = input(1);
  readonly unit = input('');
  readonly format = input<(n: number) => string>((n) => n.toFixed(1));
  readonly label = input('Carte de chaleur');
  protected readonly hover = signal<{r: number; c: number} | null>(null);

  protected readonly geo = computed(() => {
    const max = this.max();
    // Séquentiel : une seule teinte, du plus clair (calme) au plus soutenu (coup de feu).
    const color = (v: number) =>
      `color-mix(in oklch, var(--series-1) ${Math.round(8 + (v / max) * 92)}%, var(--surface))`;
    const every = this.width() < 520 ? 2 : 1;
    return {color, every};
  });
}
