import {loadFont as loadSans} from '@remotion/google-fonts/IBMPlexSans';
import {loadFont as loadCond} from '@remotion/google-fonts/IBMPlexSansCondensed';
import {loadFont as loadMono} from '@remotion/google-fonts/IBMPlexMono';

/** Charte « Ardoise » de l'app (valeurs oklch de styles.css converties en hexadécimal). */
export const C = {
  bg: '#f4f5f8',
  surface: '#fdfdfe',
  surface2: '#eef0f3',
  line: '#dfe2e7',
  lineStrong: '#8a909b',
  fg: '#23272f',
  muted: '#5d6470',
  accent: '#2f5aa0',
  accentSoft: '#e3ebf8',
  accentInk: '#244a86',
  ok: '#2f7a4f',
  okSoft: '#e0f2e6',
  warn: '#8a6418',
  warnSoft: '#fbefd6',
  bad: '#a8322a',
  badSoft: '#f9e4e1',
  // Écran cuisine (toujours sombre).
  kBg: '#0f1319',
  kCol: '#161b22',
  kCard: '#222832',
  kLine: '#353c47',
  kFg: '#f4f5f7',
  kMuted: '#b0b7c2',
  kNew: '#f2c14e',
  kPrep: '#6fa8e6',
  kDone: '#6cc68c',
  kLate: '#f0715f',
  kInk: '#0f1319',
  // Habillage vidéo.
  stage: '#0b0f15',
  stage2: '#121926',
  glow: '#3d7be0',
  brandOrange: '#F5A524',
};

export const F = {
  sans: loadSans('normal', {weights: ['400', '500', '600', '700'], subsets: ['latin', 'latin-ext']}).fontFamily,
  cond: loadCond('normal', {weights: ['500', '600', '700'], subsets: ['latin', 'latin-ext']}).fontFamily,
  mono: loadMono('normal', {weights: ['400', '500', '600'], subsets: ['latin', 'latin-ext']}).fontFamily,
};
