import React from 'react';
import {AbsoluteFill, useCurrentFrame, useVideoConfig} from 'remotion';
import {type FloorEvent, FloorStage} from '../screens/FloorStage';
import {C, F} from '../theme';
import {Bell, Cube, at, ease, lin} from '../ui/kit';

/** La simulation 3D tourne un peu plus vite que la vidéo (trajets plus vifs). */
const SPEED = 1.7;

type V3 = [number, number, number];
const view = (at: number, position: V3, target: V3, ms: number): FloorEvent => ({at, run: (w) => w.scene.setView(position, target, ms)});

const OVERVIEW: [V3, V3] = [[0, 21, 14.5], [0, 0, -0.6]];

/**
 * Scénario de la salle (secondes de simulation). Fil rouge : la table 9,
 * en terrasse — arrivée des clients, prise de commande, cuisine, passe, service.
 */
const EVENTS: FloorEvent[] = [
  view(0, ...OVERVIEW, 0),
  // Une table se libère : les clients se lèvent et sortent, un serveur débarrasse.
  {at: 1, run: (w) => w.table(4, {status: 'free', guests: 0})},
  view(1.2, [-2.5, 12.5, 15.5], [-3.5, 0, 3], 3500),
  // Arrivée de la table 9.
  {at: 2, run: (w) => w.table(9, {status: 'occupied', guests: 4})},
  // Nouvelle commande : le serveur va la prendre, puis accroche le ticket au rail.
  {at: 9, run: (w) => w.order('o9', {table: 9, status: 'pending', stations: ['chaud', 'chaud', 'bar']})},
  {at: 10, run: (w) => w.table(33, {status: 'occupied', guests: 2})},
  {at: 12, run: (w) => w.order('o1', {status: 'ready'})},
  {at: 14, run: (w) => w.order('o1', {status: 'served'})},
  // Plan rapproché sur la cuisine : les postes s'activent.
  view(18, [-0.5, 7.2, 1.8], [-0.3, 0.9, -5.8], 2800),
  {at: 26.5, run: (w) => w.order('o9', {status: 'in_preparation'})},
  {at: 27, run: (w) => w.order('o5', {status: 'in_preparation'})},
  // Prête : l'assiette glisse vers la passe ; servie : le serveur l'apporte.
  {at: 33, run: (w) => w.order('o9', {status: 'ready'})},
  view(34.5, [-2.5, 13, 12.5], [-3.5, 0, 1.2], 3000),
  {at: 35, run: (w) => w.order('o9', {status: 'served'})},
  view(45, ...OVERVIEW, 3500),
  {at: 47, run: (w) => w.table(31, {status: 'free', guests: 0})},
];

/** Légendes calées sur la simulation (ce qu'on voit à l'écran). */
const CAPTIONS: [number, number, string][] = [
  [1, 8.5, 'Table 4 libérée : les clients repartent, un serveur débarrasse'],
  [8.5, 14, 'Table 9 : les clients arrivent par l\'entrée'],
  [14, 18, 'Le serveur prend la commande à table'],
  [18, 26.5, 'En cuisine, chaque poste s\'active'],
  [26.5, 33, 'Le ticket de la table 9 est au rail, le chaud et le bar s\'y mettent'],
  [33, 36, 'Prête : l\'assiette arrive sur la passe'],
  [36, 45, 'Le serveur l\'apporte jusqu\'à la table'],
];

export const S07Floor: React.FC<{dur: number}> = ({dur}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const A = (x: number) => at(dur, x);
  const sim = (f / fps) * SPEED;
  const caption = CAPTIONS.find(([a, b]) => sim >= a && sim < b);
  const capK = caption ? Math.min(lin(sim, [caption[0], caption[0] + 0.4], [0, 1]), lin(sim, [caption[1] - 0.4, caption[1]], [1, 0])) : 0;
  const levels = ease(f, A(0.74), A(0.8));
  const alert = ease(f, A(0.87), A(0.91));
  return (
    <AbsoluteFill style={{background: '#eef0f4'}}>
      <FloorStage events={EVENTS} speed={SPEED} />
      {/* Barre de l'app « Salle en direct » */}
      <div
        style={{
          position: 'absolute',
          left: 32,
          right: 32,
          top: 26,
          height: 74,
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          padding: '0 24px',
          borderRadius: 18,
          background: 'rgba(253,253,254,0.92)',
          boxShadow: '0 10px 30px rgba(20,26,36,0.12), 0 0 0 1px #dfe2e7',
          fontFamily: F.sans,
          color: C.fg,
          opacity: ease(f, 6, 24),
        }}
      >
        <Cube size={30} color={C.accent} />
        <b style={{fontSize: 26}}>Salle en direct</b>
        {[
          ['9', 'occupées'],
          ['3', 'réservées'],
          ['31', 'clients'],
        ].map(([n, l]) => (
          <span key={l} style={{padding: '6px 12px', borderRadius: 8, border: '1px solid #dfe2e7', fontSize: 18, color: C.muted}}>
            <b style={{color: C.fg, fontSize: 21}}>{n}</b> {l}
          </span>
        ))}
        <span style={{marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, fontSize: 19, fontWeight: 600, color: C.ok}}>
          <span style={{width: 11, height: 11, borderRadius: 6, background: C.ok}} /> Synchronisé
        </span>
      </div>
      {/* Légende des états */}
      <div
        style={{
          position: 'absolute',
          left: 32,
          top: 118,
          display: 'flex',
          gap: 18,
          padding: '10px 16px',
          borderRadius: 12,
          background: 'rgba(253,253,254,0.9)',
          boxShadow: '0 0 0 1px #dfe2e7',
          fontFamily: F.sans,
          fontSize: 18,
          color: C.fg,
          opacity: ease(f, A(0.66), A(0.7)),
        }}
      >
        {[
          ['Libre', '#7d8798', false],
          ['Occupée', '#3563b0', false],
          ['Réservée', '#c28a2c', true],
          ['Plat prêt', C.ok, false],
        ].map(([l, c, dashed]) => (
          <span key={l as string} style={{display: 'flex', alignItems: 'center', gap: 8}}>
            <i style={{width: 20, height: 14, borderRadius: 4, border: `3px ${dashed ? 'dashed' : 'solid'} ${c}`, background: dashed ? '#fbefd6' : (c as string)}} />
            {l as string}
          </span>
        ))}
      </div>
      {/* Légende de l'action en cours */}
      {caption && (
        <div
          style={{
            position: 'absolute',
            left: 32,
            bottom: 36,
            padding: '16px 26px',
            borderRadius: 16,
            background: 'rgba(15,19,25,0.86)',
            color: '#f4f6fa',
            fontFamily: F.sans,
            fontSize: 30,
            fontWeight: 600,
            opacity: capK,
            transform: `translateY(${(1 - capK) * 14}px)`,
          }}
        >
          {caption[2]}
        </div>
      )}
      {/* Niveau par niveau : vue éclatée des étages */}
      <LevelStack k={levels} f={f} />
      {/* Alerte salle : plat qui attend trop */}
      {alert > 0 && (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: 128,
            transform: `translateX(-50%) translateY(${(1 - alert) * -30}px)`,
            opacity: alert,
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            padding: '14px 24px',
            borderRadius: 14,
            background: C.warnSoft,
            border: `2px solid ${C.warn}`,
            color: C.fg,
            fontFamily: F.sans,
            fontSize: 26,
            fontWeight: 600,
            boxShadow: '0 16px 40px rgba(20,26,36,0.2)',
          }}
        >
          <Bell size={30} color={C.warn} /> Table 11 prête au passe, toujours pas servie
        </div>
      )}
    </AbsoluteFill>
  );
};

/** Les trois niveaux empilés (comme la vue « Tous les niveaux » de l'app). */
const LevelStack: React.FC<{k: number; f: number}> = ({k, f}) => {
  if (k <= 0) return null;
  const levels = [
    ['Toit-terrasse', '1 occ.'],
    ['1er étage', '2 occ.'],
    ['RDC', '9 occ.'],
  ];
  return (
    <div
      style={{
        position: 'absolute',
        right: 40,
        top: 130,
        width: 430,
        padding: '18px 20px 26px',
        borderRadius: 18,
        background: 'rgba(253,253,254,0.94)',
        boxShadow: '0 20px 50px rgba(20,26,36,0.18), 0 0 0 1px #dfe2e7',
        fontFamily: F.sans,
        opacity: k,
        transform: `translateX(${(1 - k) * 60}px)`,
      }}
    >
      <div style={{fontSize: 16, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: C.muted}}>Niveau par niveau</div>
      <div style={{position: 'relative', height: 330, perspective: 900}}>
        {levels.map(([name, occ], i) => {
          const highlighted = i === 2 - (Math.floor(f / 25) % 3);
          return (
            <div
              key={name}
              style={{
                position: 'absolute',
                left: 40,
                top: 20 + i * 92,
                width: 300,
                height: 170,
                borderRadius: 14,
                background: highlighted ? C.accentSoft : '#f4f5f8',
                border: `2px solid ${highlighted ? C.accent : '#c9ced6'}`,
                transform: 'rotateX(58deg) rotateZ(-28deg)',
                boxShadow: '0 20px 30px rgba(20,26,36,0.15)',
              }}
            >
              {[0, 1, 2, 3, 4, 5].map((j) => (
                <i
                  key={j}
                  style={{position: 'absolute', left: 30 + (j % 3) * 85, top: 35 + Math.floor(j / 3) * 70, width: 26, height: 26, borderRadius: '50%', background: (j + i) % 3 ? '#3563b0' : '#7d8798'}}
                />
              ))}
              <span
                style={{
                  position: 'absolute',
                  left: 10,
                  top: 8,
                  fontSize: 18,
                  fontWeight: 700,
                  color: C.fg,
                }}
              >
                {name} · {occ}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
