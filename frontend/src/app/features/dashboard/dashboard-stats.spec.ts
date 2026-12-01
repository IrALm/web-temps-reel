import type {OrderStatus} from '@resto/shared';
import type {MenuItemWithId} from '../../core/services/menu-api.service';
import type {OrderWithId} from '../../core/services/orders-api.service';
import {computeStats, delta, euros, OPEN_HOURS, periodRanges} from './dashboard-stats';

/** Dates en heure locale, comme les calculs du tableau de bord. */
const at = (month: number, day: number, hour: number, minute = 0) => new Date(2026, month - 1, day, hour, minute);

const MENU: MenuItemWithId[] = [
  {id: 'steak', name: 'Steak frites', price: 15, category: 'Plats'},
  {id: 'tarte', name: 'Tarte tatin', price: 7, category: 'Desserts'},
  {id: 'cafe', name: 'Café', price: 3, category: 'Boissons'},
];

let seq = 0;
function order(
  createdAt: Date,
  status: OrderStatus,
  items: [string, number][],
  {waiterId = 'w1', servedAfterMin = 0} = {},
): OrderWithId {
  return {
    id: `o${++seq}`,
    tableNumber: 1,
    waiterId,
    status,
    items: items.map(([menuItemId, quantity]) => ({menuItemId, quantity, constraints: []})),
    createdAt: createdAt.toISOString(),
    updatedAt: new Date(createdAt.getTime() + servedAfterMin * 60_000).toISOString(),
  };
}

// Mercredi 4 novembre 2026, 14 h 30.
const NOW = at(11, 4, 14, 30);

describe('periodRanges', () => {
  it("compare « aujourd'hui » au même jour de la semaine dernière", () => {
    const r = periodRanges('today', NOW);

    expect(r.current).toEqual({from: at(11, 4, 0), to: NOW});
    expect(r.previous).toEqual({from: at(10, 28, 0), to: at(10, 28, 14, 30)});
    expect(r.previousFullDay).toEqual({from: at(10, 28, 0), to: at(10, 29, 0)});
    expect(r.prevLabel).toBe('mercredi dernier');
  });

  it('compare 7 jours aux 7 jours précédents et charge tout avant aujourd’hui', () => {
    const r = periodRanges('7d', NOW);

    expect(r.current.from).toEqual(at(10, 29, 0));
    expect(r.previous).toEqual({from: at(10, 22, 0), to: at(10, 28, 14, 30)});
    expect(r.fetch).toEqual({from: at(10, 22, 0), to: at(11, 4, 0)});
    expect(r.previousFullDay).toBeNull();
    expect(r.prevLabel).toBe('les 7 jours précédents');
  });

  it('couvre 30 jours', () => {
    expect(periodRanges('30d', NOW).current.from).toEqual(at(10, 6, 0));
  });
});

describe("computeStats · aujourd'hui", () => {
  const orders = [
    order(at(11, 4, 12, 10), 'served', [['steak', 2]], {servedAfterMin: 20}), // 30 €
    order(
      at(11, 4, 12, 40),
      'pending',
      [
        ['tarte', 1],
        ['cafe', 2],
      ],
      {waiterId: 'w2'},
    ), // 13 €
    order(at(11, 4, 13, 5), 'cancelled', [['steak', 1]]), // exclue
    order(at(10, 28, 12, 0), 'served', [['steak', 1]]), // semaine dernière, avant 14 h 30
    order(at(10, 28, 20, 0), 'served', [['tarte', 1]]), // semaine dernière, après 14 h 30
  ];
  const stats = computeStats('today', periodRanges('today', NOW), orders, MENU);

  it('calcule les totaux sans les commandes annulées', () => {
    expect(stats.totals).toEqual({
      revenue: 43,
      orders: 2,
      avgTicket: 21.5,
      itemsSold: 5,
      cancelled: 1,
      avgServiceMin: 20,
    });
  });

  it('compare à la même plage horaire de la semaine dernière', () => {
    expect(stats.previous.revenue).toBe(15);
    expect(stats.previous.orders).toBe(1);
  });

  it('trace un CA cumulé par heure, arrêté à l’heure courante', () => {
    const at12 = OPEN_HOURS.indexOf(12);
    expect(stats.timeline.cumulative).toBe(true);
    expect(stats.timeline.current[0]).toBe(0); // 11 h
    expect(stats.timeline.current[at12]).toBe(43);
    expect(stats.timeline.current[OPEN_HOURS.indexOf(14)]).toBe(43);
    expect(stats.timeline.current[OPEN_HOURS.indexOf(15)]).toBeNull();
    // La journée de comparaison est tracée en entier.
    expect(stats.timeline.previous[at12]).toBe(15);
    expect(stats.timeline.previous.at(-1)).toBe(22);
  });

  it("trouve l'heure de pointe", () => {
    expect(stats.peakHour).toEqual({hour: 12, orders: 2, share: 1});
    expect(stats.heat).toBeNull();
  });

  it('répartit par catégorie dans l’ordre de la carte', () => {
    expect(stats.categories.map((c) => c.name)).toEqual(['Plats', 'Desserts', 'Boissons']);
    expect(stats.categories[0]).toMatchObject({revenue: 30, qty: 2});
    expect(stats.categories[0].share).toBeCloseTo(30 / 43);
  });

  it('classe les plats par quantité puis par CA', () => {
    expect(stats.top.map((t) => t.id)).toEqual(['steak', 'cafe', 'tarte']);
  });

  it('classe les serveurs par CA', () => {
    expect(stats.waiters).toEqual([
      {id: 'w1', orders: 1, revenue: 30},
      {id: 'w2', orders: 1, revenue: 13},
    ]);
    expect(stats.bestDay).toBeNull();
  });
});

describe('computeStats · 7 jours', () => {
  const orders = [
    order(at(11, 3, 12, 15), 'served', [['steak', 2]]), // mardi : 30 €
    order(at(11, 4, 13, 0), 'served', [['tarte', 1]]), // mercredi : 7 €
  ];
  const stats = computeStats('7d', periodRanges('7d', NOW), orders, MENU);

  it('trace un CA par jour et trouve le meilleur jour', () => {
    expect(stats.timeline.cumulative).toBe(false);
    expect(stats.timeline.current).toEqual([0, 0, 0, 0, 0, 30, 7]);
    expect(stats.bestDay?.revenue).toBe(30);
  });

  it('remplit la carte de chaleur jour × heure (moyenne par jour de semaine)', () => {
    const heat = stats.heat!;
    expect(heat.rows).toHaveLength(7);
    expect(heat.values[1][OPEN_HOURS.indexOf(12)]).toBe(1); // mardi, 12 h
    expect(heat.values[2][OPEN_HOURS.indexOf(13)]).toBe(1); // mercredi, 13 h
    expect(heat.max).toBe(1);
  });

  it('ne trouve pas d’heure de pointe sans commande', () => {
    expect(computeStats('7d', periodRanges('7d', NOW), [], MENU).peakHour).toBeNull();
  });
});

describe('delta et euros', () => {
  it('calcule une variation relative, nulle si la référence est 0', () => {
    expect(delta(120, 100)).toBeCloseTo(0.2);
    expect(delta(50, 100)).toBeCloseTo(-0.5);
    expect(delta(5, 0)).toBeNull();
  });

  it('formate en euros à la française', () => {
    expect(euros(12.5, 2)).toMatch(/^12,50\s€$/);
    expect(euros(1234)).toMatch(/^1\s234\s€$/);
  });
});
