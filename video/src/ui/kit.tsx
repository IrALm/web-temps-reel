import React from 'react';
import {AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {C, F} from '../theme';

// ------------------------------------------------------------ Animation

const EASE = Easing.bezier(0.22, 1, 0.36, 1);

/** 0 → 1 entre deux images, avec une courbe douce (clampée). */
export function ease(frame: number, start: number, end: number): number {
  return interpolate(frame, [start, end], [0, 1], {easing: EASE, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
}

/** Valeur linéaire clampée. */
export function lin(frame: number, input: number[], output: number[]): number {
  return interpolate(frame, input, output, {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
}

/** Apparition « ressort » à partir de l'image `start`. */
export function usePop(start: number, damping = 14): number {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  return spring({frame: frame - start, fps, config: {damping, mass: 0.7}});
}

/** Image de la scène correspondant à une fraction de sa durée. */
export const at = (dur: number, fraction: number) => Math.round(dur * fraction);

// ------------------------------------------------------------ Habillage

/** Fond de scène : ardoise sombre, grille fine et halos bleutés. */
export const Backdrop: React.FC<{light?: boolean}> = ({light}) => {
  const frame = useCurrentFrame();
  const drift = Math.sin(frame / 90) * 40;
  return (
    <AbsoluteFill style={{background: light ? C.bg : `radial-gradient(1200px 800px at ${30 + drift / 20}% 20%, #18243a 0%, ${C.stage} 60%)`}}>
      <AbsoluteFill
        style={{
          backgroundImage: `linear-gradient(${light ? 'rgba(35,39,47,0.05)' : 'rgba(255,255,255,0.035)'} 1px, transparent 1px), linear-gradient(90deg, ${light ? 'rgba(35,39,47,0.05)' : 'rgba(255,255,255,0.035)'} 1px, transparent 1px)`,
          backgroundSize: '64px 64px',
          backgroundPosition: `${drift}px ${drift / 2}px`,
        }}
      />
      {!light && (
        <div
          style={{
            position: 'absolute',
            width: 900,
            height: 900,
            right: -200 + drift,
            bottom: -300,
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(61,123,224,0.22), transparent 65%)',
          }}
        />
      )}
    </AbsoluteFill>
  );
};

/** Fondu d'entrée et de sortie de chaque scène. */
export const SceneFade: React.FC<{dur: number; children: React.ReactNode}> = ({dur, children}) => {
  const frame = useCurrentFrame();
  const opacity = lin(frame, [0, 10, dur - 10, dur], [0, 1, 1, 0]);
  return <AbsoluteFill style={{opacity}}>{children}</AbsoluteFill>;
};

/** Sur-titre + titre de scène, qui glissent en place. */
export const Title: React.FC<{
  kicker?: string;
  title: string;
  sub?: string;
  start?: number;
  x?: number;
  y?: number;
  width?: number;
  align?: 'left' | 'center';
  dark?: boolean;
}> = ({kicker, title, sub, start = 6, x = 120, y = 110, width = 760, align = 'left', dark = true}) => {
  const frame = useCurrentFrame();
  const k = ease(frame, start, start + 22);
  const k2 = ease(frame, start + 8, start + 32);
  return (
    <div style={{position: 'absolute', left: x, top: y, width, textAlign: align, fontFamily: F.sans}}>
      {kicker && (
        <div
          style={{
            opacity: k,
            transform: `translateY(${(1 - k) * 16}px)`,
            fontFamily: F.cond,
            fontWeight: 700,
            fontSize: 24,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            color: '#7fa8ec',
            marginBottom: 14,
          }}
        >
          {kicker}
        </div>
      )}
      <div
        style={{
          opacity: k,
          transform: `translateY(${(1 - k) * 28}px)`,
          fontWeight: 700,
          fontSize: 64,
          lineHeight: 1.08,
          letterSpacing: '-0.02em',
          color: dark ? '#f4f6fa' : C.fg,
        }}
      >
        {title}
      </div>
      {sub && (
        <div style={{opacity: k2, transform: `translateY(${(1 - k2) * 20}px)`, marginTop: 20, fontSize: 28, lineHeight: 1.4, color: dark ? '#b8c2d3' : C.muted}}>
          {sub}
        </div>
      )}
    </div>
  );
};

/** Puce de bénéfice qui apparaît à son image. */
export const Bullet: React.FC<{start: number; children: React.ReactNode; icon?: React.ReactNode}> = ({start, children, icon}) => {
  const frame = useCurrentFrame();
  const k = ease(frame, start, start + 18);
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 18,
        opacity: k,
        transform: `translateX(${(1 - k) * -30}px)`,
        fontFamily: F.sans,
        fontSize: 32,
        fontWeight: 600,
        color: '#eef2f8',
        marginBottom: 26,
      }}
    >
      <span
        style={{
          display: 'grid',
          placeItems: 'center',
          width: 52,
          height: 52,
          borderRadius: 14,
          background: 'rgba(61,123,224,0.18)',
          border: '1px solid rgba(127,168,236,0.45)',
          color: '#9cc0f5',
          flex: 'none',
        }}
      >
        {icon ?? <Check />}
      </span>
      {children}
    </div>
  );
};

/** Pastille d'information flottante (ex. « Temps réel »). */
export const Badge: React.FC<{children: React.ReactNode; color?: string; style?: React.CSSProperties}> = ({children, color = C.glow, style}) => (
  <div
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 10,
      padding: '10px 18px',
      borderRadius: 999,
      background: 'rgba(13,19,28,0.82)',
      border: `1px solid ${color}`,
      color: '#eef2f8',
      fontFamily: F.sans,
      fontWeight: 600,
      fontSize: 22,
      boxShadow: `0 0 30px ${color}55`,
      ...style,
    }}
  >
    <span style={{width: 10, height: 10, borderRadius: 5, background: color}} />
    {children}
  </div>
);

// ------------------------------------------------------------ Appareils

/** Téléphone : écran 390 × 844 (repère des écrans de l'app), mis à l'échelle. */
export const Phone: React.FC<{x: number; y: number; scale?: number; rotate?: number; children: React.ReactNode; style?: React.CSSProperties}> = ({
  x,
  y,
  scale = 1,
  rotate = 0,
  children,
  style,
}) => (
  <div
    style={{
      position: 'absolute',
      left: x,
      top: y,
      width: 390 + 28,
      height: 844 + 28,
      padding: 14,
      borderRadius: 64,
      background: 'linear-gradient(145deg, #2b3240, #11151c)',
      boxShadow: '0 40px 80px rgba(0,0,0,0.45), inset 0 0 0 2px #3a4252',
      transform: `scale(${scale}) rotate(${rotate}deg)`,
      transformOrigin: 'top left',
      ...style,
    }}
  >
    <div style={{position: 'relative', width: 390, height: 844, borderRadius: 50, overflow: 'hidden', background: C.bg}}>
      {children}
      <div style={{position: 'absolute', top: 10, left: 195 - 60, width: 120, height: 32, borderRadius: 18, background: '#0b0d11'}} />
    </div>
  </div>
);

/** Écran mural / moniteur : bord fin, contenu en pixels réels. */
export const Monitor: React.FC<{x: number; y: number; width: number; height: number; scale?: number; children: React.ReactNode; stand?: boolean}> = ({
  x,
  y,
  width,
  height,
  scale = 1,
  children,
  stand,
}) => (
  <div style={{position: 'absolute', left: x, top: y, transform: `scale(${scale})`, transformOrigin: 'top left'}}>
    <div style={{padding: 12, borderRadius: 22, background: '#0a0d12', boxShadow: '0 40px 90px rgba(0,0,0,0.5), inset 0 0 0 2px #2a303b'}}>
      <div style={{position: 'relative', width, height, borderRadius: 12, overflow: 'hidden'}}>{children}</div>
    </div>
    {stand && (
      <div style={{margin: '0 auto', width: 160, height: 60, background: 'linear-gradient(#1a1f28, #0e1117)', clipPath: 'polygon(30% 0, 70% 0, 100% 100%, 0 100%)'}} />
    )}
  </div>
);

/** Ordinateur portable : écran + base. */
export const Laptop: React.FC<{x: number; y: number; width: number; height: number; scale?: number; children: React.ReactNode}> = ({x, y, width, height, scale = 1, children}) => (
  <div style={{position: 'absolute', left: x, top: y, transform: `scale(${scale})`, transformOrigin: 'top left'}}>
    <div style={{padding: 14, borderRadius: '20px 20px 6px 6px', background: '#0a0d12', boxShadow: 'inset 0 0 0 2px #2a303b'}}>
      <div style={{position: 'relative', width, height, borderRadius: 6, overflow: 'hidden'}}>{children}</div>
    </div>
    <div style={{width: width + 28 + 120, marginLeft: -60, height: 22, borderRadius: '0 0 18px 18px', background: 'linear-gradient(#c9ced6, #8d949f)'}} />
  </div>
);

/** Doigt / curseur : se déplace entre des points et « tape » (onde) aux images indiquées. */
export type FingerKey = {f: number; x: number; y: number; tap?: boolean};

export const Finger: React.FC<{keys: FingerKey[]; frame: number; color?: string}> = ({keys, frame, color = C.accent}) => {
  if (!keys.length || frame < keys[0].f - 12) return null;
  let x = keys[0].x;
  let y = keys[0].y;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1];
    const b = keys[i];
    if (frame >= b.f) {
      x = b.x;
      y = b.y;
      continue;
    }
    if (frame > b.f - 14) {
      const k = ease(frame, b.f - 14, b.f);
      x = a.x + (b.x - a.x) * k;
      y = a.y + (b.y - a.y) * k;
    }
    break;
  }
  const lastTap = [...keys].reverse().find((k) => k.tap && frame >= k.f);
  const since = lastTap ? frame - lastTap.f : 99;
  const press = since < 6 ? 0.82 : 1;
  const appear = ease(frame, keys[0].f - 12, keys[0].f);
  const fade = 1 - ease(frame, keys[keys.length - 1].f + 20, keys[keys.length - 1].f + 32);
  return (
    <div style={{position: 'absolute', left: x, top: y, pointerEvents: 'none', opacity: appear * fade, zIndex: 50}}>
      {since < 18 && (
        <div
          style={{
            position: 'absolute',
            left: -10 - since * 2,
            top: -10 - since * 2,
            width: 20 + since * 4,
            height: 20 + since * 4,
            borderRadius: '50%',
            border: `3px solid ${color}`,
            opacity: 1 - since / 18,
          }}
        />
      )}
      <div
        style={{
          position: 'absolute',
          left: -18,
          top: -18,
          width: 36,
          height: 36,
          borderRadius: '50%',
          background: 'rgba(255,255,255,0.55)',
          border: `3px solid ${color}`,
          boxShadow: '0 6px 16px rgba(0,0,0,0.25)',
          transform: `scale(${press})`,
        }}
      />
    </div>
  );
};

// ------------------------------------------------------------ Icônes (traits, style de l'app)

const Svg: React.FC<{size?: number; children: React.ReactNode; color?: string; stroke?: number}> = ({size = 26, children, color = 'currentColor', stroke = 2}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

export const Check: React.FC<{size?: number}> = ({size}) => (
  <Svg size={size}>
    <path d="m5 12 5 5 9-10" />
  </Svg>
);
export const Bell: React.FC<{size?: number; color?: string}> = ({size, color}) => (
  <Svg size={size} color={color}>
    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
    <path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" />
  </Svg>
);
export const Speaker: React.FC<{size?: number; color?: string}> = ({size, color}) => (
  <Svg size={size} color={color}>
    <path d="M11 5 6 9H2v6h4l5 4z" />
    <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" />
  </Svg>
);
export const Wifi: React.FC<{size?: number; color?: string; off?: boolean}> = ({size, color, off}) => (
  <Svg size={size} color={color}>
    <path d="M2 8.8a15 15 0 0 1 20 0M5 12.6a10 10 0 0 1 14 0M8.5 16.4a5 5 0 0 1 7 0" />
    <circle cx="12" cy="20" r="0.6" />
    {off && <path d="m3 3 18 18" />}
  </Svg>
);
export const Chat: React.FC<{size?: number; color?: string}> = ({size, color}) => (
  <Svg size={size} color={color}>
    <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
  </Svg>
);
export const Download: React.FC<{size?: number; color?: string}> = ({size, color}) => (
  <Svg size={size} color={color}>
    <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />
  </Svg>
);
export const Cube: React.FC<{size?: number; color?: string}> = ({size, color}) => (
  <Svg size={size} color={color}>
    <path d="m12 2 9 5-9 5-9-5z" />
    <path d="m3 12 9 5 9-5M3 17l9 5 9-5" />
  </Svg>
);
export const Phone2: React.FC<{size?: number; color?: string}> = ({size, color}) => (
  <Svg size={size} color={color}>
    <rect x="6" y="2" width="12" height="20" rx="2.5" />
    <path d="M11 18h2" />
  </Svg>
);
export const Screen: React.FC<{size?: number; color?: string}> = ({size, color}) => (
  <Svg size={size} color={color}>
    <rect x="2" y="4" width="20" height="13" rx="2" />
    <path d="M8 21h8M12 17v4" />
  </Svg>
);
