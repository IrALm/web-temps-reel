import React from 'react';
import {AbsoluteFill, Img, staticFile, useCurrentFrame} from 'remotion';
import {VIDEO_CONFIG} from '../config';
import {C, F} from '../theme';
import {Backdrop, Chat, Download, Title, Wifi, at, ease, lin} from '../ui/kit';
import {Logo} from './Intro';

// ------------------------------------------------------------ 8. Équipe et fiabilité

const Card: React.FC<{x: number; start: number; icon: React.ReactNode; title: string; children: React.ReactNode}> = ({x, start, icon, title, children}) => {
  const f = useCurrentFrame();
  const k = ease(f, start, start + 20);
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: 330,
        width: 520,
        height: 620,
        borderRadius: 26,
        background: C.surface,
        boxShadow: '0 30px 70px rgba(0,0,0,0.45)',
        fontFamily: F.sans,
        color: C.fg,
        overflow: 'hidden',
        opacity: k,
        transform: `translateY(${(1 - k) * 80}px)`,
      }}
    >
      <div style={{display: 'flex', alignItems: 'center', gap: 14, padding: '22px 26px', borderBottom: `1px solid ${C.line}`, fontSize: 26, fontWeight: 700}}>
        <span style={{width: 50, height: 50, borderRadius: 14, display: 'grid', placeItems: 'center', background: C.accentSoft, color: C.accent}}>{icon}</span>
        {title}
      </div>
      <div style={{position: 'relative', padding: 26, height: 530}}>{children}</div>
    </div>
  );
};

const Bubble: React.FC<{start: number; who: string; text: string; mine?: boolean; read?: number}> = ({start, who, text, mine, read = 0}) => {
  const f = useCurrentFrame();
  const k = ease(f, start, start + 12);
  if (k <= 0) return null;
  return (
    <div style={{display: 'flex', flexDirection: 'column', alignItems: mine ? 'flex-end' : 'flex-start', marginBottom: 18, opacity: k, transform: `translateY(${(1 - k) * 16}px)`}}>
      <span style={{fontSize: 16, color: C.muted, marginBottom: 4}}>{who}</span>
      <span style={{maxWidth: 380, padding: '14px 18px', borderRadius: 18, fontSize: 22, lineHeight: 1.35, background: mine ? C.accent : C.surface2, color: mine ? '#fff' : C.fg}}>{text}</span>
      {mine && read > 0 && <span style={{fontSize: 15, color: C.ok, fontWeight: 700, marginTop: 4, opacity: read}}>Lu ✓✓</span>}
    </div>
  );
};

export const S08Team: React.FC<{dur: number}> = ({dur}) => {
  const f = useCurrentFrame();
  const A = (x: number) => at(dur, x);
  // Réseau : en ligne → coupure → reconnexion → synchronisé.
  const net = f < A(0.42) ? 'online' : f < A(0.5) ? 'lost' : f < A(0.58) ? 'retry' : 'sync';
  const netColor = net === 'online' || net === 'sync' ? C.ok : net === 'lost' ? C.bad : C.warn;
  const netText = {online: 'Synchronisé', lost: 'Connexion perdue', retry: 'Reconnexion…', sync: 'Synchronisé · état rechargé'}[net];
  const install = ease(f, A(0.8), A(0.86));
  const open = ease(f, A(0.9), A(0.96));
  return (
    <AbsoluteFill>
      <Backdrop />
      <Title kicker="Équipe et fiabilité" title="Pensé pour le coup de feu." x={260} y={90} width={1400} align="center" />
      <Card x={160} start={A(0.02)} icon={<Chat size={28} />} title="Chat d'équipe">
        <Bubble start={A(0.08)} who="Bob · salle" text="Table 4 : allergie arachide, attention aux desserts" mine read={lin(f, [A(0.24), A(0.28)], [0, 1])} />
        <Bubble start={A(0.2)} who="Chef · cuisine" text="Bien noté, on adapte la Tatin." />
        <Bubble start={A(0.3)} who="Alice · salle" text="Je prends la 12 en terrasse." />
      </Card>
      <Card x={700} start={A(0.36)} icon={<Wifi size={28} off={net === 'lost'} />} title="Connexion">
        <div style={{display: 'grid', placeItems: 'center', height: 300}}>
          <div style={{width: 200, height: 200, borderRadius: '50%', display: 'grid', placeItems: 'center', background: `${netColor}1f`, border: `4px solid ${netColor}`, color: netColor}}>
            <Wifi size={110} color={netColor} off={net === 'lost'} />
          </div>
        </div>
        <div style={{textAlign: 'center', fontSize: 30, fontWeight: 700, color: netColor}}>{netText}</div>
        <div style={{textAlign: 'center', fontSize: 20, color: C.muted, marginTop: 14, lineHeight: 1.4}}>
          Reconnexion automatique,
          <br />
          tables et commandes rechargées
        </div>
      </Card>
      <Card x={1240} start={A(0.66)} icon={<Download size={28} />} title="Installation">
        {/* Barre d'adresse avec l'icône d'installation */}
        <div style={{display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderRadius: 12, background: C.surface2, fontSize: 19, color: C.muted}}>
          <span style={{flex: 1}}>kitchup · Brasserie du Marché</span>
          <span
            style={{
              display: 'grid',
              placeItems: 'center',
              width: 40,
              height: 40,
              borderRadius: 10,
              background: f >= A(0.76) ? C.accent : 'transparent',
              color: f >= A(0.76) ? '#fff' : C.accent,
              transform: `scale(${f >= A(0.76) && f < A(0.79) ? 0.85 : 1})`,
            }}
          >
            <Download size={22} />
          </span>
        </div>
        <div style={{display: 'flex', justifyContent: 'center', gap: 26, marginTop: 40}}>
          {['Ordinateur', 'Android', 'iPhone'].map((d, i) => (
            <div key={d} style={{textAlign: 'center', fontSize: 18, color: C.muted, opacity: ease(f, A(0.8) + i * 5, A(0.84) + i * 5)}}>
              <Img
                src={staticFile('brand/kitchup-mark.svg')}
                style={{width: 92, height: 92, borderRadius: 22, display: 'block', margin: '0 auto 10px', transform: `scale(${0.6 + install * 0.4})`, boxShadow: '0 10px 24px rgba(0,0,0,0.2)'}}
              />
              {d}
            </div>
          ))}
        </div>
        <div style={{marginTop: 40, textAlign: 'center', fontSize: 22, fontWeight: 700, opacity: open}}>Sans store, toujours à jour</div>
      </Card>
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------ 9. Pour tous les restaurants

const BRANDS = [
  {name: 'Brasserie du Marché', logo: 'logos/logo-cloche.png', zones: ['Salle', 'Bar', 'Banquettes', 'Terrasse'], stations: ['Chaud', 'Froid', 'Pâtisserie', 'Bar']},
  {name: 'Pizzeria Nonna', logo: 'logos/logo-pizza.png', zones: ['Salle', 'Four', 'Terrasse'], stations: ['Four à pizza', 'Froid', 'Bar']},
  {name: 'Café du Coin', logo: 'logos/logo-tasse.png', zones: ['Comptoir', 'Salle'], stations: ['Cuisine', 'Bar']},
];

export const S09Config: React.FC<{dur: number}> = ({dur}) => {
  const f = useCurrentFrame();
  const A = (x: number) => at(dur, x);
  const index = f < A(0.3) ? 0 : f < A(0.55) ? 1 : 2;
  const brand = BRANDS[index];
  const swap = Math.min(...[A(0.3), A(0.55)].map((b) => Math.abs(f - b))) < 6 ? 0.4 : 1;
  const dark = f >= A(0.72);
  const bg = dark ? '#1b1f27' : C.surface;
  const fg = dark ? '#eef0f4' : C.fg;
  const muted = dark ? '#a9b1bd' : C.muted;
  const line = dark ? '#363c48' : C.line;
  const chip = dark ? '#262b35' : C.surface2;
  const k = ease(f, 4, 24);
  return (
    <AbsoluteFill>
      <Backdrop />
      <Title kicker="Pour tous les restaurants" title="Chacun le configure à son image." x={120} y={170} width={700} sub="Nom, logo, étages et zones, postes de cuisine et seuils de retard." />
      <div style={{position: 'absolute', left: 120, top: 640, display: 'flex', flexWrap: 'wrap', gap: 14, width: 700, opacity: ease(f, A(0.78), A(0.84))}}>
        {['Mode clair ou sombre', 'Contrastes AA', 'Navigation au clavier', 'Grandes zones tactiles'].map((t) => (
          <span key={t} style={{padding: '10px 18px', borderRadius: 999, border: '1px solid rgba(127,168,236,0.5)', color: '#dfe7f5', fontFamily: F.sans, fontSize: 22, fontWeight: 600}}>
            {t}
          </span>
        ))}
      </div>
      <div
        style={{
          position: 'absolute',
          left: 900,
          top: 120,
          width: 900,
          height: 840,
          borderRadius: 26,
          background: bg,
          color: fg,
          fontFamily: F.sans,
          padding: 36,
          boxShadow: '0 30px 80px rgba(0,0,0,0.5)',
          opacity: k,
          transform: `translateY(${(1 - k) * 60}px)`,
          transition: 'none',
        }}
      >
        <div style={{display: 'flex', alignItems: 'center', gap: 14, fontSize: 30, fontWeight: 700}}>
          Réglages
          <span style={{marginLeft: 'auto', display: 'flex', gap: 4, padding: 4, borderRadius: 10, background: chip, fontSize: 18}}>
            {['Système', 'Clair', 'Sombre'].map((m) => (
              <span key={m} style={{padding: '6px 14px', borderRadius: 8, background: (m === 'Sombre') === dark && m !== 'Système' ? (dark ? '#3a4150' : C.surface) : 'transparent', color: muted, fontWeight: 600}}>
                {m}
              </span>
            ))}
          </span>
        </div>
        <Section label="Identité" color={muted}>
          <div style={{display: 'flex', alignItems: 'center', gap: 22, opacity: swap}}>
            <Img src={staticFile(brand.logo)} style={{width: 96, height: 96, borderRadius: 20, background: '#fff', boxShadow: `0 0 0 1px ${line}`}} />
            <div style={{flex: 1, padding: '16px 20px', borderRadius: 12, border: `2px solid ${C.accent}`, fontSize: 32, fontWeight: 700}}>{brand.name}</div>
          </div>
        </Section>
        <Section label="Étages et zones" color={muted}>
          <div style={{display: 'flex', flexWrap: 'wrap', gap: 12, opacity: swap}}>
            {brand.zones.map((z) => (
              <span key={z} style={{padding: '10px 18px', borderRadius: 10, background: chip, border: `1px solid ${line}`, fontSize: 22, fontWeight: 600}}>
                {z}
              </span>
            ))}
          </div>
        </Section>
        <Section label="Postes de cuisine · seuils de retard" color={muted}>
          <div style={{opacity: swap}}>
            {brand.stations.map((s, i) => (
              <div key={s} style={{display: 'flex', alignItems: 'center', padding: '12px 0', borderBottom: `1px solid ${line}`, fontSize: 23}}>
                <b style={{flex: 1}}>{s}</b>
                <span style={{fontFamily: F.mono, color: C.warn, marginRight: 22}}>⚠ {[8, 6, 6, 3][i]} min</span>
                <span style={{fontFamily: F.mono, color: C.bad}}>● {[15, 12, 12, 6][i]} min</span>
              </div>
            ))}
          </div>
        </Section>
      </div>
    </AbsoluteFill>
  );
};

const Section: React.FC<{label: string; color: string; children: React.ReactNode}> = ({label, color, children}) => (
  <div style={{marginTop: 36}}>
    <div style={{fontSize: 17, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color, marginBottom: 14}}>{label}</div>
    {children}
  </div>
);

// ------------------------------------------------------------ 10. Signature

export const S10Outro: React.FC<{dur: number}> = ({dur}) => {
  const f = useCurrentFrame();
  const A = (x: number) => at(dur, x);
  const k = ease(f, A(0.35), A(0.5));
  const cta = ease(f, A(0.55), A(0.68));
  return (
    <AbsoluteFill style={{background: `radial-gradient(1000px 700px at 50% 40%, #1d3358, ${C.stage})`, fontFamily: F.sans}}>
      <div style={{position: 'absolute', left: 0, right: 0, top: 150, display: 'flex', justifyContent: 'center'}}>
        <Logo start={6} size={0.8} />
      </div>
      <div style={{position: 'absolute', left: 0, right: 0, top: 660, textAlign: 'center', fontSize: 38, fontWeight: 600, color: '#dfe7f5', opacity: k, transform: `translateY(${(1 - k) * 20}px)`}}>
        Moins d'allers-retours · aucun ticket perdu · des plats servis chauds
      </div>
      <div style={{position: 'absolute', left: 0, right: 0, top: 770, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18, opacity: cta, transform: `scale(${0.9 + cta * 0.1})`}}>
        <span style={{padding: '22px 46px', borderRadius: 16, background: '#3d7be0', color: '#fff', fontSize: 36, fontWeight: 700, boxShadow: '0 20px 50px rgba(61,123,224,0.45)'}}>
          Essayez la démo
        </span>
        {VIDEO_CONFIG.siteUrl && <span style={{fontFamily: F.mono, fontSize: 28, color: '#9aa7ba'}}>{VIDEO_CONFIG.siteUrl}</span>}
      </div>
    </AbsoluteFill>
  );
};
