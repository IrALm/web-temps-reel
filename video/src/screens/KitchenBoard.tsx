import React from 'react';
import {C, F} from '../theme';

/**
 * Écran cuisine de l'app (mur, toujours sombre), recréé : une colonne par
 * état, tickets avec chrono, filtre par poste. Taille de référence 1600 × 900.
 */

export const BOARD_W = 1600;
export const BOARD_H = 900;
export const COLUMNS = ['À préparer', 'En préparation', 'Prêtes au passe', 'Servies récemment'] as const;
export const STATIONS = ['Tous les postes', 'Chaud', 'Froid', 'Pâtisserie', 'Bar'] as const;
const COL_COLORS = [C.kNew, C.kPrep, C.kDone, C.kMuted];

export type TicketItem = {q: number; name: string; note?: string; station: string};

export type Ticket = {
  id: string;
  table: number;
  code: string;
  waiter: string;
  time: string;
  items: TicketItem[];
  col: number;
  /** Déplacement en cours : colonne de départ et avancement 0 → 1. */
  from?: number;
  move?: number;
  /** Secondes écoulées depuis l'envoi (chrono). */
  elapsed: number;
  /** Seuils du poste le plus rapide du ticket (secondes). */
  warnAt: number;
  lateAt: number;
  /** Apparition (0 → 1) et halo de mise en avant. */
  appear?: number;
  glow?: number;
};

const COL_W = 368;
const GAP = 20;
const COL_X = (i: number) => 24 + i * (COL_W + GAP);
const TOP = 148;

function ticketHeight(t: Ticket): number {
  return 64 + t.items.length * 34 + t.items.filter((i) => i.note).length * 22 + (t.col < 3 ? 60 : 8);
}

/** Position de chaque ticket dans sa colonne (empilement). */
function layout(tickets: Ticket[], col: number, upTo?: Ticket): number {
  let y = TOP;
  for (const t of tickets) {
    if (t === upTo) break;
    if (t.col === col && (t.move === undefined || t.move >= 1)) y += ticketHeight(t) + 16;
  }
  return y;
}

export const KitchenBoard: React.FC<{tickets: Ticket[]; station: number; clock: string; children?: React.ReactNode}> = ({tickets, station, clock, children}) => {
  const filter = STATIONS[station];
  return (
    <div style={{position: 'absolute', inset: 0, width: BOARD_W, height: BOARD_H, background: C.kBg, color: C.kFg, fontFamily: F.sans, overflow: 'hidden'}}>
      {/* Barre du haut : postes et horloge */}
      <div style={{position: 'absolute', top: 22, left: 24, right: 24, height: 56, display: 'flex', alignItems: 'center', gap: 14}}>
        <span style={{fontFamily: F.cond, fontWeight: 700, fontSize: 30, letterSpacing: '0.02em'}}>Cuisine</span>
        <div style={{display: 'flex', gap: 6, padding: 5, borderRadius: 12, background: C.kCol, marginLeft: 20}}>
          {STATIONS.map((s, i) => (
            <span
              key={s}
              style={{
                padding: '9px 16px',
                borderRadius: 9,
                fontSize: 17,
                fontWeight: 600,
                background: i === station ? C.kFg : 'transparent',
                color: i === station ? C.kInk : C.kMuted,
              }}
            >
              {s}
            </span>
          ))}
        </div>
        <span style={{marginLeft: 'auto', fontFamily: F.mono, fontSize: 28, color: C.kMuted}}>{clock}</span>
      </div>
      {/* Colonnes */}
      {COLUMNS.map((name, i) => {
        const count = tickets.filter((t) => t.col === i && (t.move === undefined || t.move >= 0.5)).length;
        return (
          <div key={name} style={{position: 'absolute', left: COL_X(i), top: 96, width: COL_W, bottom: 20, borderRadius: 14, background: C.kCol}}>
            <div style={{display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', fontSize: 18, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: C.kMuted}}>
              <span style={{width: 12, height: 12, borderRadius: 6, background: COL_COLORS[i]}} />
              {name}
              <span style={{marginLeft: 'auto', fontFamily: F.mono, color: C.kFg}}>{count}</span>
            </div>
          </div>
        );
      })}
      {/* Tickets */}
      {tickets.map((t) => {
        const toY = layout(tickets, t.col, t);
        let x = COL_X(t.col) + 12;
        let y = toY;
        if (t.from !== undefined && t.move !== undefined && t.move < 1) {
          const fromY = layout(tickets, t.from, t);
          const k = t.move;
          x = COL_X(t.from) + 12 + (COL_X(t.col) - COL_X(t.from)) * k;
          y = fromY + (toY - fromY) * k - Math.sin(k * Math.PI) * 40;
        }
        const dim = filter !== 'Tous les postes' && !t.items.some((i) => i.station === filter);
        return <TicketCard key={t.id} t={t} x={x} y={y} dim={dim} />;
      })}
      {children}
    </div>
  );
};

function fmt(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

const TicketCard: React.FC<{t: Ticket; x: number; y: number; dim: boolean}> = ({t, x, y, dim}) => {
  const late = t.col < 2 && t.elapsed >= t.lateAt;
  const warn = t.col < 2 && !late && t.elapsed >= t.warnAt;
  const state = t.col;
  const appear = t.appear ?? 1;
  const glow = t.glow ?? 0;
  const timerColor = late ? C.kLate : warn ? C.kNew : C.kMuted;
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width: COL_W - 24,
        borderRadius: 12,
        background: late ? '#3a2124' : C.kCard,
        border: `2px solid ${late ? C.kLate : warn ? C.kNew : C.kLine}`,
        boxShadow: glow ? `0 0 ${40 * glow}px ${COL_COLORS[state]}` : '0 6px 16px rgba(0,0,0,0.35)',
        opacity: (dim ? 0.22 : 1) * appear,
        transform: `scale(${0.85 + appear * 0.15})`,
        overflow: 'hidden',
      }}
    >
      <div style={{height: 6, background: late ? C.kLate : COL_COLORS[state]}} />
      <div style={{display: 'flex', alignItems: 'baseline', gap: 10, padding: '10px 14px 4px'}}>
        <b style={{fontFamily: F.cond, fontSize: 32}}>T{t.table}</b>
        <span style={{fontFamily: F.mono, fontSize: 15, color: C.kMuted}}>
          #{t.code} · {t.waiter} {t.time}
        </span>
        <span style={{marginLeft: 'auto', fontFamily: F.mono, fontSize: 22, fontWeight: 600, color: timerColor}}>{fmt(t.elapsed)}</span>
      </div>
      <div style={{padding: '2px 14px 10px'}}>
        {t.items.map((i) => (
          <div key={i.name} style={{fontSize: 21, lineHeight: '34px'}}>
            <b>{i.q}×</b> {i.name}
            {i.note && <div style={{fontSize: 15, lineHeight: '22px', fontWeight: 700, color: C.kNew, textTransform: 'uppercase'}}>{i.note}</div>}
          </div>
        ))}
      </div>
      {state < 3 && (
        <div style={{margin: '0 12px 12px', height: 46, borderRadius: 10, display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: 18, background: COL_COLORS[state], color: C.kInk}}>
          {state === 0 ? 'Commencer' : state === 1 ? 'Prête' : 'Prête, appeler la salle'}
        </div>
      )}
    </div>
  );
};

/** Position du bouton d'un ticket (pour le doigt), dans le repère du tableau. */
export function ticketButton(tickets: Ticket[], id: string): {x: number; y: number} {
  const t = tickets.find((x) => x.id === id)!;
  const y = layout(tickets, t.col, t);
  return {x: COL_X(t.col) + COL_W / 2, y: y + ticketHeight(t) - 32};
}
