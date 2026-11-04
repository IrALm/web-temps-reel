import React from 'react';
import {AbsoluteFill, Img, staticFile, useCurrentFrame} from 'remotion';
import {KitchenBoard} from '../screens/KitchenBoard';
import {WaiterApp, initialWaiter} from '../screens/WaiterApp';
import {kitchenTickets} from '../data/demo';
import {C, F} from '../theme';
import {Backdrop, Laptop, Monitor, Phone, Title, at, ease, lin, usePop} from '../ui/kit';

// ------------------------------------------------------------ 1. Accroche

/** « Vendredi soir, 20 h 30 » : la salle pleine, le ticket perdu, le plat qui refroidit, puis le logo. */
export const S01Hook: React.FC<{dur: number}> = ({dur}) => {
  const f = useCurrentFrame();
  const A = (x: number) => at(dur, x);
  const reveal = ease(f, A(0.8), A(0.9));
  const chaos = 1 - reveal;
  return (
    <AbsoluteFill style={{background: C.stage, fontFamily: F.sans}}>
      <AbsoluteFill style={{opacity: chaos}}>
        <Backdrop />
        {/* Horloge */}
        <div style={{position: 'absolute', left: 140, top: 150, opacity: ease(f, 4, 24)}}>
          <div style={{fontFamily: F.cond, fontWeight: 600, fontSize: 30, letterSpacing: '0.18em', color: '#7fa8ec', textTransform: 'uppercase'}}>Vendredi soir</div>
          <div style={{fontFamily: F.mono, fontWeight: 600, fontSize: 170, color: '#f4f6fa', letterSpacing: '-0.03em', lineHeight: 1}}>
            20:{String(29 + Math.min(1, Math.floor(f / 30))).padStart(2, '0')}
          </div>
        </div>
        <Pain start={A(0.22)} x={140} y={520} title="Salle pleine" text="Toutes les tables attendent" color="#f0b45a" />
        <Pain start={A(0.34)} x={140} y={650} title="Cuisine sous pression" text="Les bons s'empilent" color="#f0715f" />
        <Pain start={A(0.46)} x={140} y={780} title="Un ticket se perd" text="La table 9 ne viendra jamais" color="#f0715f" />
        <FallingTicket start={A(0.46)} />
        <CoolingPlate start={A(0.58)} />
      </AbsoluteFill>
      {/* Logo */}
      <AbsoluteFill style={{opacity: reveal, display: 'grid', placeItems: 'center', background: `radial-gradient(900px 600px at 50% 45%, #1d3358, ${C.stage})`}}>
        <Logo start={A(0.82)} size={1} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

const Pain: React.FC<{start: number; x: number; y: number; title: string; text: string; color: string}> = ({start, x, y, title, text, color}) => {
  const f = useCurrentFrame();
  const k = ease(f, start, start + 16);
  const shake = f > start && f < start + 20 ? Math.sin(f * 2.2) * (1 - (f - start) / 20) * 6 : 0;
  return (
    <div
      style={{
        position: 'absolute',
        left: x + shake,
        top: y,
        width: 620,
        display: 'flex',
        alignItems: 'center',
        gap: 22,
        padding: '18px 24px',
        borderRadius: 18,
        background: 'rgba(255,255,255,0.05)',
        border: `1px solid ${color}66`,
        opacity: k,
        transform: `translateX(${(1 - k) * -40}px)`,
      }}
    >
      <span style={{width: 16, height: 16, borderRadius: 8, background: color, boxShadow: `0 0 18px ${color}`}} />
      <div>
        <div style={{fontSize: 34, fontWeight: 700, color: '#f4f6fa'}}>{title}</div>
        <div style={{fontSize: 22, color: '#9aa7ba'}}>{text}</div>
      </div>
    </div>
  );
};

/** Ticket papier qui tombe en tournoyant et disparaît. */
const FallingTicket: React.FC<{start: number}> = ({start}) => {
  const f = useCurrentFrame();
  const t = Math.max(0, f - start);
  if (f < start) return null;
  return (
    <div
      style={{
        position: 'absolute',
        left: 1060 + Math.sin(t / 9) * 70,
        top: 120 + t * 7,
        width: 220,
        padding: '18px 18px 26px',
        background: '#f7f3ea',
        color: '#2a2622',
        fontFamily: F.mono,
        fontSize: 18,
        lineHeight: 1.5,
        transform: `rotate(${t * 3.5}deg)`,
        opacity: lin(t, [0, 8, 90, 110], [0, 1, 1, 0]),
        boxShadow: '0 20px 40px rgba(0,0,0,0.5)',
        clipPath: 'polygon(0 0, 100% 0, 100% 94%, 90% 100%, 80% 94%, 70% 100%, 60% 94%, 50% 100%, 40% 94%, 30% 100%, 20% 94%, 10% 100%, 0 94%)',
      }}
    >
      <b>TABLE 9</b>
      <br />2× Burger poulet
      <br />  sans oignon
      <br />1× Mini tacos
      <br />2× Limonade
    </div>
  );
};

/** Assiette sur la passe : la vapeur s'éteint, la couleur se ternit. */
const CoolingPlate: React.FC<{start: number}> = ({start}) => {
  const f = useCurrentFrame();
  const k = ease(f, start, start + 70);
  const appear = ease(f, start - 10, start + 8);
  const steam = 1 - k;
  return (
    <div style={{position: 'absolute', left: 1240, top: 560, width: 460, height: 360, opacity: appear}}>
      <svg width={460} height={360} viewBox="0 0 460 360">
        {[0, 1, 2].map((i) => {
          const ph = ((f / 40 + i / 3) % 1);
          return (
            <path
              key={i}
              d={`M${170 + i * 60} ${150 - ph * 70} q 18 -20 0 -40 q -18 -20 0 -40`}
              stroke="#ffffff"
              strokeWidth={8}
              strokeLinecap="round"
              fill="none"
              opacity={steam * (1 - ph) * 0.6}
            />
          );
        })}
        <ellipse cx={230} cy={250} rx={200} ry={70} fill="#e9e6df" />
        <ellipse cx={230} cy={240} rx={150} ry={48} fill="#f6f4ef" />
        <ellipse cx={230} cy={228} rx={95} ry={32} fill={k < 0.5 ? '#c8763a' : '#8f7a68'} opacity={1} />
        <ellipse cx={200} cy={220} rx={40} ry={14} fill={k < 0.5 ? '#6f9e4a' : '#7d8670'} />
      </svg>
      <div style={{textAlign: 'center', fontSize: 26, fontWeight: 700, color: '#9aa7ba', marginTop: -20}}>
        Sur la passe depuis <span style={{fontFamily: F.mono, color: k > 0.5 ? '#f0715f' : '#f4f6fa'}}>{Math.round(4 + k * 8)} min</span>
      </div>
    </div>
  );
};

/** Logo KitchUp (pictogramme + nom) qui apparaît en ressort. */
export const Logo: React.FC<{start: number; size?: number; tagline?: boolean}> = ({start, size = 1, tagline = true}) => {
  const f = useCurrentFrame();
  const pop = usePop(start, 12);
  const k = ease(f, start + 10, start + 30);
  return (
    <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', transform: `scale(${size})`}}>
      <Img
        src={staticFile('brand/kitchup-mark.svg')}
        style={{width: 220, height: 220, transform: `scale(${pop}) rotate(${(1 - pop) * -12}deg)`, filter: 'drop-shadow(0 30px 60px rgba(0,0,0,0.5))'}}
      />
      <div style={{marginTop: 34, fontFamily: F.sans, fontWeight: 700, fontSize: 110, letterSpacing: '-0.03em', color: '#f4f6fa', opacity: k, transform: `translateY(${(1 - k) * 20}px)`}}>
        Kitch<span style={{color: '#7fa8ec'}}>Up</span>
      </div>
      {tagline && (
        <div style={{fontFamily: F.cond, fontWeight: 600, fontSize: 34, letterSpacing: '0.2em', textTransform: 'uppercase', color: '#9aa7ba', opacity: ease(f, start + 22, start + 40)}}>
          La cuisine connectée
        </div>
      )}
    </div>
  );
};

// ------------------------------------------------------------ 2. Promesse

/** Trois appareils reliés en temps réel : téléphone, écran cuisine, plan de salle. */
export const S02Promise: React.FC<{dur: number}> = ({dur}) => {
  const f = useCurrentFrame();
  const A = (x: number) => at(dur, x);
  const p1 = ease(f, A(0.05), A(0.2));
  const p2 = ease(f, A(0.12), A(0.27));
  const p3 = ease(f, A(0.19), A(0.34));
  const link = ease(f, A(0.35), A(0.55));
  const phone = {x: 230, y: 330};
  const wall = {x: 960, y: 330};
  const desk = {x: 1650, y: 330};
  return (
    <AbsoluteFill>
      <Backdrop />
      <Title kicker="KitchUp · la cuisine connectée" title="La salle, la cuisine et le service, enfin synchronisés." x={260} y={80} width={1400} align="center" />
      {/* Liens lumineux */}
      <svg width={1920} height={1080} style={{position: 'absolute', inset: 0}}>
        {[
          [phone, wall],
          [wall, desk],
        ].map(([a, b], i) => {
          const d = `M${a.x + 120} ${a.y + 330} C ${a.x + 300} ${a.y + 180}, ${b.x - 300} ${b.y + 180}, ${b.x - 160} ${b.y + 330}`;
          return (
            <g key={i}>
              <path d={d} stroke="#3d7be0" strokeWidth={4} fill="none" strokeDasharray="1200" strokeDashoffset={1200 * (1 - link)} opacity={0.8} />
              {link >= 1 && [0, 0.33, 0.66].map((o) => <Pulse key={o} d={d} offset={i * 0.5 + o} />)}
            </g>
          );
        })}
      </svg>
      <div style={{opacity: p1, transform: `translateY(${(1 - p1) * 60}px)`}}>
        <Phone x={phone.x - 30} y={phone.y} scale={0.72}>
          <WaiterApp s={{...initialWaiter, table: '9', guests: 4, category: 'Plats', cart: {'burger-poulet': 2}}} />
        </Phone>
        <Label x={phone.x + 120} y={980} text="Serveur · téléphone" />
      </div>
      <div style={{opacity: p2, transform: `translateY(${(1 - p2) * 60}px)`}}>
        <Monitor x={wall.x - 330} y={wall.y + 90} width={1600} height={900} scale={0.41} stand>
          <KitchenBoard tickets={kitchenTickets()} station={0} clock="20:31" />
        </Monitor>
        <Label x={wall.x} y={980} text="Cuisine · écran mural" />
      </div>
      <div style={{opacity: p3, transform: `translateY(${(1 - p3) * 60}px)`}}>
        <Laptop x={desk.x - 290} y={desk.y + 110} width={540} height={330}>
          <MiniFloor />
        </Laptop>
        <Label x={desk.x - 10} y={980} text="Responsable · salle 3D" />
      </div>
    </AbsoluteFill>
  );
};

/** Impulsion qui parcourt un lien (rendu image par image, sans animation CSS). */
const Pulse: React.FC<{d: string; offset: number}> = ({d, offset}) => {
  const f = useCurrentFrame();
  const k = ((f / 45 + offset) % 1) * 100;
  return <path d={d} stroke="#ffffff" strokeWidth={6} fill="none" pathLength={100} strokeDasharray="6 94" strokeDashoffset={-k} strokeLinecap="round" />;
};

const Label: React.FC<{x: number; y: number; text: string}> = ({x, y, text}) => (
  <div style={{position: 'absolute', left: x - 200, top: y, width: 400, textAlign: 'center', fontFamily: F.cond, fontWeight: 600, fontSize: 28, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#b8c2d3'}}>
    {text}
  </div>
);

/** Plan de salle miniature (vue de dessus) pour l'ordinateur du responsable. */
export const MiniFloor: React.FC = () => {
  const f = useCurrentFrame();
  const tables: [number, number, string][] = [
    [80, 120, C.accent],
    [170, 120, C.accent],
    [260, 120, '#c28a2c'],
    [80, 210, '#7d8798'],
    [170, 210, C.accent],
    [260, 210, C.accent],
    [380, 150, C.accent],
    [460, 150, '#7d8798'],
    [380, 240, C.accent],
    [460, 240, '#c28a2c'],
  ];
  return (
    <AbsoluteFill style={{background: '#efe7da'}}>
      <div style={{position: 'absolute', left: 0, right: 0, top: 0, height: 60, background: '#c9cdd2'}} />
      <div style={{position: 'absolute', left: 20, top: 18, fontFamily: F.sans, fontWeight: 700, fontSize: 16, color: C.fg}}>Cuisine · passe</div>
      {tables.map(([x, y, c], i) => (
        <div key={i} style={{position: 'absolute', left: x - 22, top: y - 22, width: 44, height: 44, borderRadius: '50%', background: '#b98557', boxShadow: `0 0 0 4px ${c}`}} />
      ))}
      <div
        style={{
          position: 'absolute',
          left: 250 + Math.sin(f / 20) * 120,
          top: 80 + Math.abs(Math.cos(f / 20)) * 60,
          width: 16,
          height: 16,
          borderRadius: 8,
          background: '#2f8a57',
          boxShadow: '0 0 12px #2f8a57',
        }}
      />
    </AbsoluteFill>
  );
};
