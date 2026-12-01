import {type Type} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {BarChartComponent, DonutChartComponent, HeatmapComponent, LineChartComponent, type LineSeries} from './charts';

/** jsdom n'a pas de ResizeObserver : les graphiques gardent leur largeur par défaut (600 px). */
class ResizeObserverStub {
  observe() {}
  disconnect() {}
}

async function mount<T>(type: Type<T>, inputs: Record<string, unknown>) {
  const fixture: ComponentFixture<T> = TestBed.createComponent(type);
  for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
  await fixture.whenStable();
  return {fixture, el: fixture.nativeElement as HTMLElement};
}

const key = (target: Element, k: string) => target.dispatchEvent(new KeyboardEvent('keydown', {key: k, bubbles: true}));

describe('Graphiques du tableau de bord', () => {
  beforeEach(() => vi.stubGlobal('ResizeObserver', ResizeObserverStub));
  afterEach(() => vi.unstubAllGlobals());

  describe('courbe', () => {
    const series: LineSeries[] = [
      {name: "Aujourd'hui", values: [0, 40, null, null], color: 'red', area: true},
      {name: 'Mercredi dernier', values: [10, 20, 30, 100], color: 'grey', dashed: true},
    ];

    it('trace une ligne par série, l’aire de la première et le point « maintenant »', async () => {
      const {el} = await mount(LineChartComponent, {labels: ['11h', '12h', '13h', '14h'], series, label: 'CA'});

      const lines = el.querySelectorAll('path.line');
      expect(lines).toHaveLength(2);
      expect(lines[1].classList).toContain('dashed');
      expect(el.querySelectorAll('path.area')).toHaveLength(1);
      // Les valeurs manquantes (heures à venir) ne sont pas tracées : 2 points seulement.
      expect(lines[0].getAttribute('d')!.match(/[ML]/g)).toHaveLength(2);
      // Point final sur la dernière valeur connue de la première série (index 1).
      const dot = el.querySelector('circle.end-dot')!;
      const label12h = [...el.querySelectorAll('text.tick')].find((t) => t.textContent!.trim() === '12h')!;
      expect(Number(dot.getAttribute('cx'))).toBeCloseTo(Number(label12h.getAttribute('x')));
      expect(el.querySelector('svg')!.getAttribute('aria-label')).toBe('CA');
    });

    it('arrondit l’axe à une valeur « ronde » et formate les graduations', async () => {
      const {el} = await mount(LineChartComponent, {
        labels: ['a', 'b'],
        series: [{name: 's', values: [0, 87], color: 'red'}],
        format: (n: number) => `${n} €`,
      });

      const ticks = [...el.querySelectorAll('text.tick')]
        .map((t) => t.textContent!.trim())
        .filter((t) => t.endsWith('€'));
      expect(ticks).toEqual(['0 €', '25 €', '50 €', '75 €', '100 €']);
    });

    it('se lit au clavier : flèches pour parcourir, Échap pour fermer l’infobulle', async () => {
      const {fixture, el} = await mount(LineChartComponent, {labels: ['11h', '12h', '13h', '14h'], series});
      const svg = el.querySelector('svg')!;

      key(svg, 'ArrowRight');
      key(svg, 'ArrowRight');
      key(svg, 'ArrowRight');
      fixture.detectChanges();
      const tip = el.querySelector('.tip')!;
      expect(tip.querySelector('.tip-t')!.textContent).toBe('13h');
      // Pas de valeur à 13 h pour aujourd'hui : un tiret, jamais 0.
      expect(tip.textContent).toContain('—');
      expect(tip.textContent).toContain('30');

      key(svg, 'Escape');
      fixture.detectChanges();
      expect(el.querySelector('.tip')).toBeNull();

      key(svg, 'ArrowLeft'); // depuis rien : dernière valeur
      fixture.detectChanges();
      expect(el.querySelector('.tip-t')!.textContent).toBe('14h');
    });
  });

  describe('colonnes', () => {
    it('met en valeur la colonne du pic avec son libellé', async () => {
      const {el} = await mount(BarChartComponent, {
        labels: ['11h', '12h', '13h'],
        values: [2, 9, 4],
        highlight: 1,
        peakLabel: 'Coup de feu',
        color: 'red',
        muted: 'pink',
      });

      const bars = [...el.querySelectorAll<SVGPathElement>('path.bar')];
      expect(bars.map((b) => b.style.fill)).toEqual(['pink', 'red', 'pink']);
      expect(el.querySelector('text.peak')!.textContent!.trim()).toBe('Coup de feu');
      expect([...el.querySelectorAll('g.bar-hit')].map((g) => g.getAttribute('aria-label'))).toEqual([
        '11h : 2',
        '12h : 9',
        '13h : 4',
      ]);
    });

    it('affiche une infobulle au focus clavier', async () => {
      const {fixture, el} = await mount(BarChartComponent, {labels: ['11h', '12h'], values: [2, 9], unit: 'commandes'});

      el.querySelectorAll('g.bar-hit')[1].dispatchEvent(new FocusEvent('focus'));
      fixture.detectChanges();

      expect(el.querySelector('.tip .tip-t')!.textContent).toBe('12h');
      expect(el.querySelector('.tip .tip-r')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('9 commandes');
    });
  });

  describe('anneau', () => {
    const segments = [
      {name: 'Plats', value: 60, color: 'red'},
      {name: 'Desserts', value: 30, color: 'blue'},
      {name: 'Boissons', value: 10, color: 'green'},
      {name: 'Entrées', value: 0, color: 'grey'},
    ];

    it('dessine une part par catégorie non vide, avec son pourcentage, et le total au centre', async () => {
      const {el} = await mount(DonutChartComponent, {segments, format: (n: number) => `${n} €`});

      expect(el.querySelectorAll('path[role="button"]')).toHaveLength(3);
      expect([...el.querySelectorAll('.legend b')].map((b) => b.textContent)).toEqual(['60 %', '30 %', '10 %']);
      expect(el.querySelector('.donut-v')!.textContent!.trim()).toBe('100 €');
      expect(el.querySelector('.donut-l')!.textContent!.trim()).toBe('Total');
    });

    it('sélectionne une catégorie au clic, et la désélectionne au second', async () => {
      const {fixture, el} = await mount(DonutChartComponent, {segments});
      const emitted: (string | null)[] = [];
      fixture.componentInstance.activeChange.subscribe((v) => emitted.push(v));

      el.querySelectorAll<HTMLButtonElement>('.legend button')[1].click();
      fixture.componentRef.setInput('active', 'Desserts');
      fixture.detectChanges();
      expect(el.querySelector('.donut-v')!.textContent!.trim()).toBe('30 %');
      expect(el.querySelector('.donut-l')!.textContent!.trim()).toBe('Desserts');
      expect(el.querySelectorAll('.legend li.dim')).toHaveLength(2);

      el.querySelectorAll<HTMLButtonElement>('.legend button')[1].click();
      expect(emitted).toEqual(['Desserts', null]);
    });

    it('se pilote aussi au clavier sur l’anneau', async () => {
      const {fixture, el} = await mount(DonutChartComponent, {segments});
      const emitted: (string | null)[] = [];
      fixture.componentInstance.activeChange.subscribe((v) => emitted.push(v));

      el.querySelector('path[role="button"]')!.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter'}));

      expect(emitted).toEqual(['Plats']);
    });
  });

  describe('carte de chaleur', () => {
    it('donne une cellule lisible par case, avec une teinte croissante', async () => {
      const {fixture, el} = await mount(HeatmapComponent, {
        rows: ['Lun', 'Mar'],
        cols: ['12h', '13h'],
        values: [
          [0, 2],
          [4, 1],
        ],
        max: 4,
        unit: 'commandes',
      });

      const cells = [...el.querySelectorAll<HTMLElement>('[role="cell"]')];
      expect(cells.map((c) => c.getAttribute('aria-label'))).toEqual([
        'Lun 12h : 0.0',
        'Lun 13h : 2.0',
        'Mar 12h : 4.0',
        'Mar 13h : 1.0',
      ]);
      expect(cells[0].style.background).toContain('8%');
      expect(cells[2].style.background).toContain('100%');

      cells[1].dispatchEvent(new FocusEvent('focus'));
      fixture.detectChanges();
      expect(el.querySelector('.cell-tip .tip-t')!.textContent).toBe('Lun · 13h');
      expect(el.querySelector('.cell-tip .tip-r')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('2.0 commandes');
    });
  });
});
