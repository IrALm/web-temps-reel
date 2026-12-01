/**
 * Alertes sonores et tactiles (navigateur uniquement, silencieuses si
 * l'appareil ne les permet pas). Les navigateurs n'autorisent le son
 * qu'après un premier geste de l'utilisateur sur la page.
 */

export type AlertMode = 'bip' | 'voix' | 'muet';

let audio: AudioContext | null = null;

/** Deux notes courtes, reconnaissables dans le bruit d'un service. */
export function beep(): void {
  try {
    const Ctx =
      window.AudioContext ?? (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
    if (!Ctx) return;
    audio ??= new Ctx();
    const c = audio;
    void c.resume();
    [0, 0.18].forEach((delay, i) => {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.frequency.value = i ? 1046 : 784;
      const t = c.currentTime + delay;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      osc.connect(gain).connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.18);
    });
  } catch {
    /* audio indisponible */
  }
}

export function speak(text: string): void {
  try {
    if (!('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'fr-FR';
    u.rate = 0.95;
    const fr = window.speechSynthesis.getVoices().find((v) => v.lang?.startsWith('fr'));
    if (fr) u.voice = fr;
    window.speechSynthesis.speak(u);
  } catch {
    /* synthèse vocale indisponible */
  }
}

/** Vibration courte (Android ; ignorée sur iPhone, qui ne l'expose pas aux pages web). */
export function vibrate(): void {
  try {
    navigator.vibrate?.([180, 80, 180]);
  } catch {
    /* ignoré */
  }
}

export function alertWith(mode: AlertMode, text: string): void {
  if (mode === 'bip') beep();
  else if (mode === 'voix') speak(text);
}

export function readAlertMode(key: string, fallback: AlertMode): AlertMode {
  try {
    const v = localStorage.getItem(key);
    return v === 'bip' || v === 'voix' || v === 'muet' ? v : fallback;
  } catch {
    return fallback;
  }
}

export function saveAlertMode(key: string, mode: AlertMode): void {
  try {
    localStorage.setItem(key, mode);
  } catch {
    /* ignoré */
  }
}
