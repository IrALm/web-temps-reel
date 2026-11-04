import React from 'react';
import {AbsoluteFill, useCurrentFrame, useVideoConfig} from 'remotion';
import {KitchenBoard, type Ticket, ticketButton} from '../screens/KitchenBoard';
import {kitchenTickets} from '../data/demo';
import {C, F} from '../theme';
import {Backdrop, Badge, Finger, type FingerKey, Monitor, Speaker, at, ease, lin} from '../ui/kit';
import {t9} from './Service';

/** Les chronos défilent en accéléré pour montrer le passage à l'ambre puis au rouge. */
const TIME_LAPSE = 30;
const SCALE = 0.93;
const MON_X = 205;
const MON_Y = 34;

export const S05Kitchen: React.FC<{dur: number}> = ({dur}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const A = (x: number) => at(dur, x);
  const elapsed = (f / fps) * TIME_LAPSE;

  // Table 9 : arrive, « Commencer », puis « Prête ».
  const start = A(0.2);
  const ready = A(0.76);
  let col = 0;
  let from: number | undefined;
  let move: number | undefined;
  if (f >= start) {
    col = 1;
    from = 0;
    move = ease(f, start, start + 18);
  }
  if (f >= ready) {
    col = 2;
    from = 1;
    move = ease(f, ready, ready + 18);
  }
  const t9Ticket = t9({
    col,
    from,
    move,
    elapsed: (f / fps) * TIME_LAPSE * 0.25,
    appear: ease(f, A(0.02), A(0.06)),
    glow: f < start ? lin(f, [A(0.02), A(0.06), A(0.18)], [0, 1, 0.4]) : f >= ready ? lin(f, [ready, ready + 18, ready + 60], [0, 1, 0.5]) : 0,
  });
  const tickets: Ticket[] = [t9Ticket, ...kitchenTickets().map((t) => (t.col < 2 ? {...t, elapsed: t.elapsed + elapsed} : t))];

  // Filtre par poste : Chaud, Froid, Pâtisserie, Bar, puis tous.
  const stationBeats = [A(0.42), A(0.49), A(0.55), A(0.61), A(0.67)];
  const station = [1, 2, 3, 4, 0][stationBeats.filter((b) => f >= b).length - 1] ?? 0;
  // Centre de chaque onglet de poste sur l'écran (Tous, Chaud, Froid, Pâtisserie, Bar).
  const tabX = [256, 387, 472, 576, 672];

  const keys: FingerKey[] = [
    {f: start - 14, ...ticketButton(tickets.map((t) => (t.id === 't9' ? {...t, col: 0, from: undefined, move: undefined} : t)), 't9')},
    {f: start, ...ticketButton(tickets.map((t) => (t.id === 't9' ? {...t, col: 0, from: undefined, move: undefined} : t)), 't9'), tap: true},
    ...stationBeats.map((b, i) => ({f: b, x: tabX[[1, 2, 3, 4, 0][i]], y: 50, tap: true})),
    {f: ready, ...ticketButton(tickets.map((t) => (t.id === 't9' ? {...t, col: 1, from: undefined, move: undefined} : t)), 't9'), tap: true},
  ];

  const clockMin = 31 + Math.floor(elapsed / 60);
  const voice = lin(f, [A(0.03), A(0.06), A(0.2), A(0.24)], [0, 1, 1, 0]);
  return (
    <AbsoluteFill>
      <Backdrop />
      <Monitor x={MON_X} y={MON_Y} width={1600} height={900} scale={SCALE}>
        <KitchenBoard tickets={tickets} station={station} clock={`20:${String(clockMin % 60).padStart(2, '0')}`}>
          <Finger keys={keys} frame={f} color={C.kPrep} />
          <div style={{position: 'absolute', right: 40, bottom: 30, fontFamily: F.mono, fontSize: 15, color: C.kMuted}}>chronos accélérés ×{TIME_LAPSE}</div>
        </KitchenBoard>
      </Monitor>
      {/* Annonce vocale de la nouvelle commande */}
      <div
        style={{
          position: 'absolute',
          right: 150,
          top: 210,
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          padding: '18px 26px',
          borderRadius: 20,
          background: '#f4f6fa',
          color: C.fg,
          fontFamily: F.sans,
          fontSize: 30,
          fontWeight: 700,
          boxShadow: '0 20px 50px rgba(0,0,0,0.5)',
          opacity: voice,
          transform: `scale(${0.9 + voice * 0.1})`,
        }}
      >
        <Speaker size={40} color={C.accent} />« Nouvelle commande, table 9 »
      </div>
      <div style={{position: 'absolute', left: 0, right: 0, top: 932, display: 'flex', justifyContent: 'center', gap: 18}}>
        {[
          [A(0.05), 'Annonce à voix haute', C.kNew],
          [A(0.28), 'Une colonne par étape', C.kPrep],
          [A(0.42), 'Un écran par poste', C.glow],
          [A(0.6), 'Seuils de retard par poste', C.kLate],
        ].map(([b, text, color]) => {
          const k = ease(f, b as number, (b as number) + 15);
          return (
            <div key={text as string} style={{opacity: k, transform: `translateY(${(1 - k) * 20}px)`}}>
              <Badge color={color as string}>{text as string}</Badge>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
