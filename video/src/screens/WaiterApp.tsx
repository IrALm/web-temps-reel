import React from 'react';
import {Img, staticFile} from 'remotion';
import {C, F} from '../theme';
import {Bell} from '../ui/kit';

/**
 * Écran serveur de l'app (téléphone, 390 × 844), recréé et piloté par un état.
 * Les coordonnées exportées (SPOT) servent à placer le doigt sur les boutons.
 */

export type Category = 'Entrées' | 'Plats' | 'Desserts' | 'Boissons';

type MenuCard = {id: string; name: string; price: number; photo?: string; tint?: string};

const MENU: Record<Category, MenuCard[]> = {
  Entrées: [
    {id: 'mini-tacos', name: 'Mini tacos', price: 7, photo: 'menu/mini-tacos.jpg'},
    {id: 'soupe', name: "Soupe à l'oignon gratinée", price: 8.5, tint: '#c98a4a'},
    {id: 'salade', name: 'Salade César', price: 9, tint: '#7fa35a'},
    {id: 'oeufs', name: 'Œufs mayonnaise', price: 6.5, tint: '#e2c35a'},
  ],
  Plats: [
    {id: 'burger-poulet', name: 'Burger poulet', price: 13.5, photo: 'menu/burger-poulet.jpg'},
    {id: 'burger-gourmet', name: 'Burger gourmet bacon-cheddar', price: 15, photo: 'menu/burger-gourmet.jpg'},
    {id: 'burger-frites', name: 'Burger maison & frites', price: 14, photo: 'menu/burger-frites.jpg'},
    {id: 'tacos-boeuf', name: 'Tacos bœuf', price: 11, photo: 'menu/tacos-boeuf.jpg'},
  ],
  Desserts: [
    {id: 'mousse', name: 'Mousse au chocolat', price: 6.5, tint: '#6b3b22'},
    {id: 'tatin', name: 'Tarte Tatin, crème fraîche', price: 7.5, tint: '#c27a32'},
  ],
  Boissons: [
    {id: 'limonade', name: 'Limonade maison', price: 4.5, tint: '#e9d46a'},
    {id: 'eau', name: 'Eau gazeuse', price: 3, photo: 'menu/eau-gazeuse.webp'},
    {id: 'vin', name: 'Verre de vin rouge', price: 6, tint: '#7a2e2a'},
    {id: 'cafe', name: 'Café', price: 2.5, tint: '#5a3020'},
  ],
};

const PRICES = new Map(Object.values(MENU).flat().map((m) => [m.id, m]));

export const CATEGORIES: Category[] = ['Entrées', 'Plats', 'Desserts', 'Boissons'];
const CHIP = {Entrées: [16, 84], Plats: [108, 64], Desserts: [180, 90], Boissons: [278, 92]} as const;
const GRID_Y = 236;
const CARD_W = 171;
const CARD_H = 196;

/** Points utiles pour le doigt (repère de l'écran du téléphone). */
export const SPOT = {
  tableInput: {x: 130, y: 138},
  guestsPlus: {x: 344, y: 138},
  chip: (c: Category) => ({x: CHIP[c][0] + CHIP[c][1] / 2, y: 202}),
  add: (index: number) => ({x: 16 + (index % 2) * 187 + CARD_W - 24, y: GRID_Y + Math.floor(index / 2) * 208 + CARD_H - 24}),
  precision: (index: number) => ({x: 16 + (index % 2) * 187 + 44, y: GRID_Y + Math.floor(index / 2) * 208 + CARD_H - 24}),
  sheetChip: (i: number) => ({x: 24 + (i % 2) * 175 + 80, y: 590 + Math.floor(i / 2) * 58}),
  sheetSave: {x: 195, y: 790},
  send: {x: 290, y: 790},
  serve: {x: 195, y: 307},
};

export const PRECISIONS = ['Sans oignon', 'Bien cuit', 'Sauce à part', 'Sans gluten', 'Saignant', 'À point'];

export type WaiterState = {
  view: 'new' | 'mine';
  table: string;
  guests: number;
  category: Category;
  cart: Record<string, number>;
  notes: Record<string, string>;
  /** Fiche « Précision » ouverte pour ce plat. */
  sheet: string | null;
  sheetChoice: number | null;
  sent: number; // 0 → 1 : animation « envoyée »
  notification: number; // 0 → 1 : bannière « prête »
  served: number; // 0 → 1 : commande marquée servie
  undoLeft: number; // secondes restantes pour annuler
};

export const initialWaiter: WaiterState = {
  view: 'new',
  table: '',
  guests: 2,
  category: 'Entrées',
  cart: {},
  notes: {},
  sheet: null,
  sheetChoice: null,
  sent: 0,
  notification: 0,
  served: 0,
  undoLeft: 30,
};

const euro = (n: number) => `${n.toFixed(2).replace('.', ',')} €`;

export const WaiterApp: React.FC<{s: WaiterState; children?: React.ReactNode}> = ({s, children}) => {
  const count = Object.values(s.cart).reduce((a, b) => a + b, 0);
  const total = Object.entries(s.cart).reduce((sum, [id, q]) => sum + (PRICES.get(id)?.price ?? 0) * q, 0);
  return (
    <div style={{position: 'absolute', inset: 0, fontFamily: F.sans, color: C.fg, background: C.bg}}>
      <StatusBar />
      <div style={{position: 'absolute', top: 50, left: 16, right: 16, display: 'flex', alignItems: 'center', gap: 10}}>
        <Img src={staticFile('brand/kitchup-mark.svg')} style={{width: 34, height: 34, borderRadius: 9}} />
        <div style={{display: 'flex', gap: 4, padding: 4, borderRadius: 10, background: C.surface2, marginLeft: 'auto'}}>
          {(['new', 'mine'] as const).map((v) => (
            <span
              key={v}
              style={{
                padding: '7px 12px',
                borderRadius: 8,
                fontSize: 14,
                fontWeight: 600,
                background: s.view === v ? C.surface : 'transparent',
                boxShadow: s.view === v ? '0 1px 2px rgba(0,0,0,0.12)' : 'none',
                color: s.view === v ? C.fg : C.muted,
              }}
            >
              {v === 'new' ? 'Nouvelle commande' : 'Mes commandes'}
            </span>
          ))}
        </div>
      </div>
      {s.view === 'new' ? <NewOrder s={s} count={count} total={total} /> : <MyOrders s={s} />}
      <Notification k={s.notification} />
      {children}
    </div>
  );
};

const StatusBar: React.FC = () => (
  <div style={{position: 'absolute', top: 14, left: 34, right: 30, display: 'flex', justifyContent: 'space-between', fontSize: 15, fontWeight: 600}}>
    <span>20:31</span>
    <span style={{letterSpacing: 2}}>▮▮▮ ◔</span>
  </div>
);

const NewOrder: React.FC<{s: WaiterState; count: number; total: number}> = ({s, count, total}) => (
  <>
    {/* Table et couverts */}
    <div style={{position: 'absolute', top: 108, left: 16, right: 16, height: 60, display: 'flex', alignItems: 'center', gap: 12}}>
      <span style={{fontSize: 15, fontWeight: 600, color: C.muted}}>Table</span>
      <span
        style={{
          width: 80,
          height: 48,
          display: 'grid',
          placeItems: 'center',
          borderRadius: 10,
          border: `2px solid ${s.table ? C.accent : C.lineStrong}`,
          background: C.surface,
          fontFamily: F.cond,
          fontWeight: 700,
          fontSize: 26,
        }}
      >
        {s.table || '—'}
      </span>
      <span style={{marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10, fontSize: 15, color: C.muted}}>
        <b style={{color: C.fg, fontSize: 18}}>{s.guests}</b> couverts
        <span style={{width: 40, height: 40, borderRadius: 10, display: 'grid', placeItems: 'center', border: `2px solid ${C.lineStrong}`, fontSize: 22, color: C.fg}}>+</span>
      </span>
    </div>
    {/* Catégories */}
    {CATEGORIES.map((c) => (
      <span
        key={c}
        style={{
          position: 'absolute',
          top: 182,
          left: CHIP[c][0],
          width: CHIP[c][1],
          height: 40,
          display: 'grid',
          placeItems: 'center',
          borderRadius: 999,
          fontSize: 14,
          fontWeight: 600,
          background: s.category === c ? C.fg : C.surface,
          color: s.category === c ? C.bg : C.fg,
          border: `1px solid ${s.category === c ? C.fg : C.line}`,
        }}
      >
        {c}
      </span>
    ))}
    {/* Carte */}
    {MENU[s.category].slice(0, 4).map((m, i) => {
      const q = s.cart[m.id] ?? 0;
      return (
        <div
          key={m.id}
          style={{
            position: 'absolute',
            left: 16 + (i % 2) * 187,
            top: GRID_Y + Math.floor(i / 2) * 208,
            width: CARD_W,
            height: CARD_H,
            borderRadius: 14,
            overflow: 'hidden',
            background: C.surface,
            border: `${q ? 2 : 1}px solid ${q ? C.accent : C.line}`,
            boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
          }}
        >
          {m.photo ? (
            <Img src={staticFile(m.photo)} style={{width: '100%', height: 100, objectFit: 'cover'}} />
          ) : (
            <div style={{height: 100, background: `linear-gradient(135deg, ${m.tint}, ${m.tint}aa)`, display: 'grid', placeItems: 'center'}}>
              <span style={{width: 46, height: 46, borderRadius: '50%', background: 'rgba(255,255,255,0.85)', boxShadow: 'inset 0 0 0 8px rgba(0,0,0,0.06)'}} />
            </div>
          )}
          <div style={{padding: '8px 10px', fontSize: 14, fontWeight: 600, lineHeight: 1.2, height: 44, overflow: 'hidden'}}>{m.name}</div>
          <div style={{position: 'absolute', left: 10, bottom: 12, fontSize: 13, color: C.muted, fontFamily: F.mono}}>
            {s.notes[m.id] ? (
              <span style={{padding: '2px 6px', borderRadius: 6, background: C.warnSoft, color: C.warn, fontFamily: F.sans, fontWeight: 700, fontSize: 11, textTransform: 'uppercase'}}>{s.notes[m.id]}</span>
            ) : (
              euro(m.price)
            )}
          </div>
          <span
            style={{
              position: 'absolute',
              right: 8,
              bottom: 8,
              minWidth: 34,
              height: 34,
              padding: '0 8px',
              borderRadius: 999,
              display: 'grid',
              placeItems: 'center',
              background: q ? C.accent : C.surface2,
              color: q ? '#fff' : C.fg,
              fontWeight: 700,
              fontSize: q ? 16 : 22,
            }}
          >
            {q ? `×${q}` : '+'}
          </span>
        </div>
      );
    })}
    {/* Panier */}
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: 110,
        padding: '16px 16px 30px',
        background: C.surface,
        borderTop: `1px solid ${C.line}`,
        display: 'flex',
        alignItems: 'center',
        gap: 12,
      }}
    >
      <div style={{fontSize: 14, color: C.muted, lineHeight: 1.35}}>
        <b style={{color: C.fg, fontSize: 17}}>{count} article{count > 1 ? 's' : ''}</b>
        <br />
        <span style={{fontFamily: F.mono}}>{euro(total)}</span>
      </div>
      <span
        style={{
          marginLeft: 'auto',
          height: 52,
          padding: '0 20px',
          borderRadius: 12,
          display: 'grid',
          placeItems: 'center',
          background: count ? C.accent : C.surface2,
          color: count ? '#fff' : C.muted,
          fontWeight: 700,
          fontSize: 16,
        }}
      >
        Envoyer en cuisine
      </span>
    </div>
    <PrecisionSheet s={s} />
    <SentToast k={s.sent} table={s.table} />
  </>
);

const PrecisionSheet: React.FC<{s: WaiterState}> = ({s}) => {
  if (!s.sheet) return null;
  const name = PRICES.get(s.sheet)?.name ?? '';
  return (
    <>
      <div style={{position: 'absolute', inset: 0, background: 'rgba(15,19,25,0.45)'}} />
      <div style={{position: 'absolute', left: 0, right: 0, bottom: 0, height: 380, borderRadius: '22px 22px 0 0', background: C.surface, padding: '20px 24px'}}>
        <div style={{width: 44, height: 5, borderRadius: 3, background: C.line, margin: '0 auto 16px'}} />
        <div style={{fontSize: 13, fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.06em'}}>Précision</div>
        <div style={{fontSize: 20, fontWeight: 700, marginTop: 4}}>{name}</div>
        {PRECISIONS.map((p, i) => (
          <span
            key={p}
            style={{
              position: 'absolute',
              left: 24 + (i % 2) * 175,
              top: 120 + Math.floor(i / 2) * 58 - 26,
              width: 160,
              height: 46,
              borderRadius: 999,
              display: 'grid',
              placeItems: 'center',
              fontSize: 15,
              fontWeight: 600,
              border: `2px solid ${s.sheetChoice === i ? C.accent : C.line}`,
              background: s.sheetChoice === i ? C.accentSoft : C.surface,
              color: s.sheetChoice === i ? C.accentInk : C.fg,
            }}
          >
            {p}
          </span>
        ))}
        <span
          style={{
            position: 'absolute',
            left: 24,
            right: 24,
            bottom: 28,
            height: 52,
            borderRadius: 12,
            display: 'grid',
            placeItems: 'center',
            background: C.accent,
            color: '#fff',
            fontWeight: 700,
            fontSize: 16,
          }}
        >
          Enregistrer
        </span>
      </div>
    </>
  );
};

const SentToast: React.FC<{k: number; table: string}> = ({k, table}) => {
  if (k <= 0) return null;
  return (
    <div
      style={{
        position: 'absolute',
        left: 16,
        right: 16,
        top: 330,
        padding: '22px 20px',
        borderRadius: 18,
        background: C.fg,
        color: C.bg,
        textAlign: 'center',
        opacity: Math.min(1, k * 3),
        transform: `translateY(${(1 - Math.min(1, k * 2)) * 30}px) scale(${0.9 + Math.min(1, k * 2) * 0.1})`,
        boxShadow: '0 20px 50px rgba(0,0,0,0.35)',
      }}
    >
      <div style={{width: 56, height: 56, margin: '0 auto 12px', borderRadius: '50%', background: C.ok, display: 'grid', placeItems: 'center', color: '#fff', fontSize: 30}}>✓</div>
      <div style={{fontSize: 20, fontWeight: 700}}>Commande envoyée</div>
      <div style={{fontSize: 15, opacity: 0.8, marginTop: 4}}>Table {table} · en cuisine</div>
    </div>
  );
};

const MyOrders: React.FC<{s: WaiterState}> = ({s}) => (
  <div style={{position: 'absolute', top: 108, left: 16, right: 16}}>
    <Section title="À servir" count={s.served >= 1 ? 0 : 1} color={C.ok} />
    {s.served < 1 && (
      <div
        style={{
          marginBottom: 18,
          padding: 16,
          borderRadius: 14,
          background: C.okSoft,
          border: `2px solid ${C.ok}`,
          opacity: 1 - s.served,
          transform: `translateX(${s.served * 60}px)`,
        }}
      >
        <div style={{display: 'flex', alignItems: 'baseline', gap: 8}}>
          <b style={{fontFamily: F.cond, fontSize: 26}}>Table 9</b>
          <span style={{color: C.ok, fontWeight: 700, fontSize: 14}}>Prête au passe</span>
          <span style={{marginLeft: 'auto', fontFamily: F.mono, fontSize: 13, color: C.muted}}>#A47C</span>
        </div>
        <div style={{fontSize: 15, lineHeight: 1.6, marginTop: 8}}>
          2× Burger poulet <span style={{color: C.warn, fontWeight: 700, fontSize: 12}}>SANS OIGNON</span>
          <br />2× Limonade maison
          <br />1× Mini tacos
        </div>
        <div style={{marginTop: 14, height: 54, borderRadius: 12, display: 'grid', placeItems: 'center', background: C.ok, color: '#fff', fontWeight: 700, fontSize: 17}}>
          Marquer servie
        </div>
      </div>
    )}
    <Section title="En cuisine" count={2} color={C.accent} />
    {[
      ['Table 2', 'En préparation', '1× Entrecôte, frites · 1× Pavé de saumon'],
      ['Table 31', 'En attente', '2× Café gourmand · 2× Café'],
    ].map(([t, st, items]) => (
      <div key={t} style={{marginBottom: 12, padding: 14, borderRadius: 14, background: C.surface, border: `1px solid ${C.line}`}}>
        <div style={{display: 'flex', gap: 8, alignItems: 'baseline'}}>
          <b style={{fontFamily: F.cond, fontSize: 22}}>{t}</b>
          <span style={{color: C.accent, fontSize: 13, fontWeight: 700}}>{st}</span>
        </div>
        <div style={{fontSize: 14, color: C.muted, marginTop: 4}}>{items}</div>
      </div>
    ))}
    {s.served > 0 && (
      <div
        style={{
          position: 'absolute',
          top: 560,
          left: 0,
          right: 0,
          padding: '14px 16px',
          borderRadius: 14,
          background: C.fg,
          color: C.bg,
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          opacity: Math.min(1, s.served * 2),
          overflow: 'hidden',
        }}
      >
        <span style={{fontWeight: 700}}>Table 9 servie</span>
        <span style={{marginLeft: 'auto', padding: '8px 14px', borderRadius: 10, background: 'rgba(255,255,255,0.14)', fontWeight: 700}}>
          Annuler · {Math.ceil(s.undoLeft)} s
        </span>
        <span style={{position: 'absolute', left: 0, bottom: 0, height: 4, width: `${(s.undoLeft / 30) * 100}%`, background: '#7fa8ec'}} />
      </div>
    )}
  </div>
);

const Section: React.FC<{title: string; count: number; color: string}> = ({title, count, color}) => (
  <div style={{display: 'flex', alignItems: 'center', gap: 8, margin: '4px 0 10px', fontSize: 13, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: C.muted}}>
    <span style={{width: 10, height: 10, borderRadius: 5, background: color}} />
    {title}
    <span style={{marginLeft: 4, color: C.fg}}>{count}</span>
  </div>
);

/** Notification système « plat prêt » qui descend du haut de l'écran. */
const Notification: React.FC<{k: number}> = ({k}) => {
  if (k <= 0) return null;
  return (
    <div
      style={{
        position: 'absolute',
        left: 10,
        right: 10,
        top: 8 + (k - 1) * 120,
        padding: '14px 16px',
        borderRadius: 22,
        background: 'rgba(250,251,253,0.97)',
        boxShadow: '0 16px 40px rgba(0,0,0,0.3)',
        display: 'flex',
        gap: 12,
        alignItems: 'center',
        zIndex: 20,
      }}
    >
      <Img src={staticFile('brand/kitchup-mark.svg')} style={{width: 42, height: 42, borderRadius: 10}} />
      <div style={{fontSize: 15, lineHeight: 1.3}}>
        <div style={{display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700}}>
          <Bell size={16} color={C.ok} /> Table 9 prête au passe
        </div>
        <div style={{color: C.muted}}>5 articles à servir · maintenant</div>
      </div>
    </div>
  );
};
