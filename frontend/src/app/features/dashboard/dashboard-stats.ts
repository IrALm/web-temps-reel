import type {MenuItemWithId} from '../../core/services/menu-api.service';
import type {OrderWithId} from '../../core/services/orders-api.service';

/**
 * Calculs du tableau de bord, sans Angular : à partir des commandes (historique
 * + service en cours reçu en temps réel) et de la carte, produit tout ce que
 * les graphiques et les phrases du récit affichent.
 */

export type Period = 'today' | '7d' | '30d';

export const PERIODS: {value: Period; label: string}[] = [
  {value: 'today', label: "Aujourd'hui"},
  {value: '7d', label: '7 jours'},
  {value: '30d', label: '30 jours'},
];

export type Range = {from: Date; to: Date};

export type PeriodRanges = {
  current: Range;
  /** Même durée, juste avant (ou même jour la semaine dernière pour « aujourd'hui »). */
  previous: Range;
  /** Historique à charger : tout ce qui précède aujourd'hui (aujourd'hui arrive en temps réel). */
  fetch: Range;
  /** Pour « aujourd'hui » : la journée complète de comparaison (courbe en pointillés). */
  previousFullDay: Range | null;
  prevLabel: string;
};

const DAY = 24 * 60 * 60 * 1000;
/** Heures d'ouverture tracées (service du midi au service du soir). */
export const OPEN_HOURS = Array.from({length: 13}, (_, i) => 11 + i);
export const CATEGORY_ORDER = ['Entrées', 'Plats', 'Desserts', 'Boissons'];
const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
export const WEEKDAYS_SHORT = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes(), d.getSeconds());
}

export function periodRanges(period: Period, now: Date): PeriodRanges {
  const today = startOfDay(now);
  if (period === 'today') {
    const lastWeek = addDays(today, -7);
    return {
      current: {from: today, to: now},
      previous: {from: lastWeek, to: addDays(now, -7)},
      fetch: {from: lastWeek, to: addDays(lastWeek, 1)},
      previousFullDay: {from: lastWeek, to: addDays(lastWeek, 1)},
      prevLabel: `${WEEKDAYS[lastWeek.getDay()]} dernier`,
    };
  }
  const days = period === '7d' ? 7 : 30;
  const from = addDays(today, -(days - 1));
  const prevFrom = addDays(from, -days);
  return {
    current: {from, to: now},
    previous: {from: prevFrom, to: addDays(now, -days)},
    fetch: {from: prevFrom, to: today},
    previousFullDay: null,
    prevLabel: `les ${days} jours précédents`,
  };
}

// ------------------------------------------------------------ Résultats

export type Totals = {
  revenue: number;
  orders: number;
  avgTicket: number;
  itemsSold: number;
  cancelled: number;
  avgServiceMin: number | null;
};

export type Stats = {
  totals: Totals;
  previous: Totals;
  /** Évolution du CA : par heure (cumulé) pour aujourd'hui, par jour sinon. */
  timeline: {labels: string[]; current: (number | null)[]; previous: (number | null)[]; cumulative: boolean};
  /** Commandes par heure d'ouverture sur la période. */
  hourly: {label: string; hour: number; orders: number; revenue: number}[];
  peakHour: {hour: number; orders: number; share: number} | null;
  /** Commandes moyennes par jour de semaine × heure (périodes de plusieurs jours). */
  heat: {rows: string[]; cols: string[]; values: number[][]; max: number} | null;
  categories: {name: string; revenue: number; share: number; qty: number}[];
  top: {id: string; name: string; imageUrl?: string; category: string; qty: number; revenue: number}[];
  waiters: {id: string; orders: number; revenue: number}[];
  bestDay: {label: string; revenue: number} | null;
};

type MenuIndex = Map<string, MenuItemWithId>;

export function orderRevenue(order: OrderWithId, menu: MenuIndex): number {
  return order.items.reduce((sum, it) => sum + (menu.get(it.menuItemId)?.price ?? 0) * it.quantity, 0);
}

function inRange(order: OrderWithId, range: Range): boolean {
  const t = new Date(order.createdAt).getTime();
  return t >= range.from.getTime() && t < range.to.getTime();
}

function totals(orders: OrderWithId[], menu: MenuIndex): Totals {
  const kept = orders.filter((o) => o.status !== 'cancelled');
  const revenue = kept.reduce((s, o) => s + orderRevenue(o, menu), 0);
  const served = kept.filter((o) => o.status === 'served');
  const serviceMs = served
    .map((o) => new Date(o.updatedAt).getTime() - new Date(o.createdAt).getTime())
    .filter((ms) => ms > 0 && ms < 3 * 3600_000);
  return {
    revenue,
    orders: kept.length,
    avgTicket: kept.length ? revenue / kept.length : 0,
    itemsSold: kept.reduce((s, o) => s + o.items.reduce((n, it) => n + it.quantity, 0), 0),
    cancelled: orders.length - kept.length,
    avgServiceMin: serviceMs.length ? serviceMs.reduce((a, b) => a + b, 0) / serviceMs.length / 60000 : null,
  };
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const dayLabel = (d: Date) => d.toLocaleDateString('fr-FR', {weekday: 'short', day: 'numeric'}).replace('.', '');

export function computeStats(
  period: Period,
  ranges: PeriodRanges,
  all: OrderWithId[],
  menuList: MenuItemWithId[],
): Stats {
  const menu: MenuIndex = new Map(menuList.map((m) => [m.id, m]));
  const current = all.filter((o) => inRange(o, ranges.current));
  const previous = all.filter((o) => inRange(o, ranges.previous));
  const kept = current.filter((o) => o.status !== 'cancelled');

  // --- Courbe du CA
  let timeline: Stats['timeline'];
  if (period === 'today') {
    const nowHour = ranges.current.to.getHours();
    const prevDay = ranges.previousFullDay
      ? all.filter((o) => inRange(o, ranges.previousFullDay!) && o.status !== 'cancelled')
      : [];
    const cumulative = (orders: OrderWithId[], until: number | null) => {
      let sum = 0;
      return OPEN_HOURS.map((h) => {
        sum += orders
          .filter((o) => new Date(o.createdAt).getHours() === h || (h === 11 && new Date(o.createdAt).getHours() < 11))
          .reduce((s, o) => s + orderRevenue(o, menu), 0);
        return until !== null && h > until ? null : sum;
      });
    };
    timeline = {
      labels: OPEN_HOURS.map((h) => `${h}h`),
      current: cumulative(kept, nowHour),
      previous: cumulative(prevDay, null),
      cumulative: true,
    };
  } else {
    const days = period === '7d' ? 7 : 30;
    const labels: string[] = [];
    const cur: number[] = [];
    const prev: number[] = [];
    const byDay = new Map<string, number>();
    for (const o of [...kept, ...previous.filter((x) => x.status !== 'cancelled')]) {
      const k = dayKey(new Date(o.createdAt));
      byDay.set(k, (byDay.get(k) ?? 0) + orderRevenue(o, menu));
    }
    for (let i = 0; i < days; i++) {
      const d = addDays(ranges.current.from, i);
      labels.push(dayLabel(d));
      cur.push(byDay.get(dayKey(d)) ?? 0);
      prev.push(byDay.get(dayKey(addDays(d, -days))) ?? 0);
    }
    timeline = {labels, current: cur, previous: prev, cumulative: false};
  }

  // --- Heures de pointe
  const hourly = OPEN_HOURS.map((hour) => {
    const inHour = kept.filter((o) => new Date(o.createdAt).getHours() === hour);
    return {
      label: `${hour}h`,
      hour,
      orders: inHour.length,
      revenue: inHour.reduce((s, o) => s + orderRevenue(o, menu), 0),
    };
  });
  const peak = hourly.reduce<(typeof hourly)[number] | null>(
    (best, h) => (!best || h.orders > best.orders ? h : best),
    null,
  );

  // --- Carte de chaleur jour × heure (moyenne par jour de semaine)
  let heat: Stats['heat'] = null;
  if (period !== 'today') {
    const sums = WEEKDAYS_SHORT.map(() => OPEN_HOURS.map(() => 0));
    const dayCounts = WEEKDAYS_SHORT.map(() => new Set<string>());
    for (let d = new Date(ranges.current.from); d < ranges.current.to; d = addDays(d, 1)) {
      dayCounts[(d.getDay() + 6) % 7].add(dayKey(d));
    }
    for (const o of kept) {
      const t = new Date(o.createdAt);
      const hi = OPEN_HOURS.indexOf(t.getHours());
      if (hi >= 0) sums[(t.getDay() + 6) % 7][hi]++;
    }
    const values = sums.map((row, r) => row.map((v) => (dayCounts[r].size ? v / dayCounts[r].size : 0)));
    heat = {rows: WEEKDAYS_SHORT, cols: OPEN_HOURS.map((h) => `${h}h`), values, max: Math.max(1, ...values.flat())};
  }

  // --- Catégories et plats
  const byItem = new Map<string, {qty: number; revenue: number}>();
  for (const o of kept) {
    for (const it of o.items) {
      const e = byItem.get(it.menuItemId) ?? {qty: 0, revenue: 0};
      e.qty += it.quantity;
      e.revenue += (menu.get(it.menuItemId)?.price ?? 0) * it.quantity;
      byItem.set(it.menuItemId, e);
    }
  }
  const totalRevenue = kept.reduce((s, o) => s + orderRevenue(o, menu), 0);
  const catMap = new Map<string, {revenue: number; qty: number}>();
  for (const [id, e] of byItem) {
    const name = menu.get(id)?.category ?? 'Autres';
    const c = catMap.get(name) ?? {revenue: 0, qty: 0};
    c.revenue += e.revenue;
    c.qty += e.qty;
    catMap.set(name, c);
  }
  const catNames = [
    ...CATEGORY_ORDER.filter((c) => catMap.has(c)),
    ...[...catMap.keys()].filter((c) => !CATEGORY_ORDER.includes(c)),
  ];
  const categories = catNames.map((name) => {
    const c = catMap.get(name)!;
    return {name, revenue: c.revenue, qty: c.qty, share: totalRevenue ? c.revenue / totalRevenue : 0};
  });
  const top = [...byItem]
    .map(([id, e]) => ({
      id,
      name: menu.get(id)?.name ?? id,
      imageUrl: menu.get(id)?.imageUrl,
      category: menu.get(id)?.category ?? 'Autres',
      ...e,
    }))
    .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
    .slice(0, 6);

  // --- Équipe
  const byWaiter = new Map<string, {orders: number; revenue: number}>();
  for (const o of kept) {
    const w = byWaiter.get(o.waiterId) ?? {orders: 0, revenue: 0};
    w.orders++;
    w.revenue += orderRevenue(o, menu);
    byWaiter.set(o.waiterId, w);
  }
  const waiters = [...byWaiter].map(([id, w]) => ({id, ...w})).sort((a, b) => b.revenue - a.revenue);

  let bestDay: Stats['bestDay'] = null;
  if (!timeline.cumulative) {
    timeline.current.forEach((v, i) => {
      if (v !== null && (!bestDay || v > bestDay.revenue)) bestDay = {label: timeline.labels[i], revenue: v};
    });
  }

  return {
    totals: totals(current, menu),
    previous: totals(previous, menu),
    timeline,
    hourly,
    peakHour:
      peak && peak.orders > 0
        ? {hour: peak.hour, orders: peak.orders, share: kept.length ? peak.orders / kept.length : 0}
        : null,
    heat,
    categories,
    top,
    waiters,
    bestDay,
  };
}

/** Variation relative (null si la référence est nulle). */
export function delta(current: number, previous: number): number | null {
  return previous > 0 ? (current - previous) / previous : null;
}

export const euros = (n: number, digits = 0) =>
  n.toLocaleString('fr-FR', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
