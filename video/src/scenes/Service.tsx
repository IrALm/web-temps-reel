import React from 'react';
import {AbsoluteFill, useCurrentFrame, useVideoConfig} from 'remotion';
import {KitchenBoard, type Ticket} from '../screens/KitchenBoard';
import {SPOT, type Category, type WaiterState, WaiterApp, initialWaiter} from '../screens/WaiterApp';
import {T9_ITEMS, kitchenTickets} from '../data/demo';
import {C, F} from '../theme';
import {Backdrop, Badge, Bell, Bullet, Finger, type FingerKey, Monitor, Phone, Title, at, ease, lin} from '../ui/kit';

// ------------------------------------------------------------ 3. Le serveur

/** Étapes de la prise de commande (fractions de la scène). */
function waiterBeats(dur: number) {
  const A = (x: number) => at(dur, x);
  return {
    table: A(0.05),
    guests1: A(0.09),
    guests2: A(0.12),
    plats: A(0.17),
    add1: A(0.22),
    add2: A(0.26),
    prec: A(0.31),
    choice: A(0.37),
    save: A(0.43),
    boissons: A(0.5),
    lim1: A(0.55),
    lim2: A(0.58),
    entrees: A(0.64),
    tacos: A(0.69),
    send: A(0.8),
  };
}

function waiterState(f: number, dur: number): WaiterState {
  const b = waiterBeats(dur);
  const n = (...beats: number[]) => beats.filter((x) => f >= x).length;
  let category: Category = 'Entrées';
  if (f >= b.plats) category = 'Plats';
  if (f >= b.boissons) category = 'Boissons';
  if (f >= b.entrees) category = 'Entrées';
  const cart: Record<string, number> = {};
  if (n(b.add1, b.add2)) cart['burger-poulet'] = n(b.add1, b.add2);
  if (n(b.lim1, b.lim2)) cart['limonade'] = n(b.lim1, b.lim2);
  if (n(b.tacos)) cart['mini-tacos'] = 1;
  return {
    ...initialWaiter,
    table: f >= b.table ? '9' : '',
    guests: 2 + n(b.guests1, b.guests2),
    category,
    cart,
    notes: f >= b.save ? {'burger-poulet': 'Sans oignon'} : {},
    sheet: f >= b.prec && f < b.save ? 'burger-poulet' : null,
    sheetChoice: f >= b.choice ? 0 : null,
    sent: f >= b.send + 4 ? ease(f, b.send + 4, b.send + 22) : 0,
  };
}

/** Commande complète de la table 9, telle qu'envoyée. */
export const SENT_STATE: WaiterState = {
  ...initialWaiter,
  table: '9',
  guests: 4,
  category: 'Entrées',
  cart: {'burger-poulet': 2, limonade: 2, 'mini-tacos': 1},
  notes: {'burger-poulet': 'Sans oignon'},
  sent: 1,
};

export const S03Waiter: React.FC<{dur: number}> = ({dur}) => {
  const f = useCurrentFrame();
  const b = waiterBeats(dur);
  const A = (x: number) => at(dur, x);
  const tap = (frame: number, p: {x: number; y: number}): FingerKey => ({f: frame, x: p.x, y: p.y, tap: true});
  const keys: FingerKey[] = [
    {f: b.table - 12, ...SPOT.tableInput},
    tap(b.table, SPOT.tableInput),
    tap(b.guests1, SPOT.guestsPlus),
    tap(b.guests2, SPOT.guestsPlus),
    tap(b.plats, SPOT.chip('Plats')),
    tap(b.add1, SPOT.add(0)),
    tap(b.add2, SPOT.add(0)),
    tap(b.prec, SPOT.precision(0)),
    tap(b.choice, SPOT.sheetChip(0)),
    tap(b.save, SPOT.sheetSave),
    tap(b.boissons, SPOT.chip('Boissons')),
    tap(b.lim1, SPOT.add(0)),
    tap(b.lim2, SPOT.add(0)),
    tap(b.entrees, SPOT.chip('Entrées')),
    tap(b.tacos, SPOT.add(0)),
    tap(b.send, SPOT.send),
  ];
  const enter = ease(f, 0, 24);
  return (
    <AbsoluteFill>
      <Backdrop />
      <Title kicker="Le serveur · sur son téléphone" title="La commande se prend à table." x={140} y={150} width={820} />
      <div style={{position: 'absolute', left: 140, top: 420}}>
        <Bullet start={A(0.15)}>La carte en photos</Bullet>
        <Bullet start={A(0.22)}>L'ajout en un geste</Bullet>
        <Bullet start={A(0.33)}>Les précisions en un clic</Bullet>
        <Bullet start={A(0.8)}>Envoyée directement en cuisine</Bullet>
      </div>
      <div style={{transform: `translateY(${(1 - enter) * 200}px)`, opacity: enter}}>
        <Phone x={1200} y={104}>
          <WaiterApp s={waiterState(f, dur)}>
            <Finger keys={keys} frame={f} />
          </WaiterApp>
        </Phone>
      </div>
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------ 4. Le temps réel

/** Ticket de la table 9 sur l'écran cuisine. */
export function t9(patch: Partial<Ticket> = {}): Ticket {
  return {id: 't9', table: 9, code: 'A47C', waiter: 'Bob', time: '20:31', col: 0, elapsed: 0, warnAt: 3 * 60, lateAt: 6 * 60, items: T9_ITEMS, ...patch};
}

export const S04Realtime: React.FC<{dur: number}> = ({dur}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const A = (x: number) => at(dur, x);
  const travel = ease(f, A(0.18), A(0.42));
  const arrived = f >= A(0.42);
  const appear = ease(f, A(0.42), A(0.47));
  const glow = arrived ? lin(f, [A(0.42), A(0.5), A(0.8)], [1, 1, 0.3]) : 0;
  // Trajet de l'impulsion : du téléphone à la colonne « À préparer ».
  const p0 = {x: 520, y: 560};
  const p3 = {x: 905, y: 380};
  const c1 = {x: 650, y: 200};
  const c2 = {x: 780, y: 200};
  const bez = (t: number, a: number, b: number, c: number, d: number) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d;
  const dot = {x: bez(travel, p0.x, c1.x, c2.x, p3.x), y: bez(travel, p0.y, c1.y, c2.y, p3.y)};
  const base = kitchenTickets();
  const tickets = arrived ? [t9({appear, glow, elapsed: (f - A(0.42)) / fps}), ...base] : base;
  return (
    <AbsoluteFill>
      <Backdrop />
      <Title kicker="Temps réel" title="Reçue en cuisine à l'instant." x={260} y={60} width={1400} align="center" />
      <Phone x={170} y={230} scale={0.84}>
        <WaiterApp s={SENT_STATE} />
      </Phone>
      <Monitor x={760} y={260} width={1600} height={900} scale={0.66}>
        <KitchenBoard tickets={tickets} station={0} clock="20:31" />
      </Monitor>
      <svg width={1920} height={1080} style={{position: 'absolute', inset: 0}}>
        <path d={`M${p0.x} ${p0.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p3.x} ${p3.y}`} stroke="#3d7be0" strokeWidth={3} strokeDasharray="10 12" fill="none" opacity={travel > 0 ? 0.7 : 0} />
      </svg>
      {travel > 0 && travel < 1 && (
        <div
          style={{
            position: 'absolute',
            left: dot.x - 22,
            top: dot.y - 22,
            width: 44,
            height: 44,
            borderRadius: '50%',
            background: 'radial-gradient(circle, #ffffff, #7fa8ec 45%, rgba(61,123,224,0) 70%)',
            boxShadow: '0 0 40px #3d7be0',
          }}
        />
      )}
      <div style={{position: 'absolute', left: 0, right: 0, bottom: 70, display: 'flex', justifyContent: 'center', gap: 20, opacity: ease(f, A(0.48), A(0.58))}}>
        <Badge color={C.kDone}>Synchronisé en temps réel</Badge>
        <Badge>Zéro papier</Badge>
        <Badge color={C.kNew}>Aucun ticket perdu</Badge>
      </div>
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------ 6. Plat prêt

export const S06Ready: React.FC<{dur: number}> = ({dur}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const A = (x: number) => at(dur, x);
  const notifIn = ease(f, A(0.06), A(0.12));
  const notifOut = ease(f, A(0.34), A(0.4));
  const buzzing = f >= A(0.08) && f < A(0.26);
  const shake = buzzing ? Math.sin(f * 2.6) * 2.2 : 0;
  const served = ease(f, A(0.52), A(0.58));
  const undoLeft = f >= A(0.52) ? Math.max(0, 30 - (f - A(0.52)) / fps) : 30;
  const state: WaiterState = {...initialWaiter, view: 'mine', notification: notifIn * (1 - notifOut), served, undoLeft};
  const tapKeys: FingerKey[] = [{f: A(0.44), ...SPOT.serve}, {f: A(0.5), ...SPOT.serve, tap: true}];
  return (
    <AbsoluteFill>
      <Backdrop />
      <Title kicker="Plat prêt" title="Le serveur est prévenu à la seconde." x={140} y={150} width={840} />
      <div style={{position: 'absolute', left: 140, top: 450}}>
        <Bullet start={A(0.1)} icon={<Bell size={26} />}>
          Bip et vibration
        </Bullet>
        <Bullet start={A(0.5)}>Servie en un geste</Bullet>
        <Bullet start={A(0.62)}>Une erreur ? Annulable 30 secondes</Bullet>
      </div>
      {/* Ondes du bip autour du téléphone */}
      {buzzing &&
        [0, 1, 2].map((i) => {
          const ph = ((f - A(0.08)) / 24 + i / 3) % 1;
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: 1200 + 209 - 260 * (0.6 + ph),
                top: 104 + 436 - 260 * (0.6 + ph),
                width: 520 * (0.6 + ph),
                height: 520 * (0.6 + ph),
                borderRadius: '50%',
                border: `4px solid ${C.kDone}`,
                opacity: (1 - ph) * 0.6,
              }}
            />
          );
        })}
      {buzzing && (
        <div style={{position: 'absolute', left: 1050, top: 150, fontFamily: F.cond, fontWeight: 700, fontSize: 40, color: C.kDone, transform: `rotate(-12deg)`}}>bip !</div>
      )}
      <Phone x={1200} y={104} rotate={shake}>
        <WaiterApp s={state}>
          <Finger keys={tapKeys} frame={f} color={C.ok} />
        </WaiterApp>
      </Phone>
    </AbsoluteFill>
  );
};
