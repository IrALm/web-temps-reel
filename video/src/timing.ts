import {staticFile} from 'remotion';

export const FPS = 30;

export type SceneId = 's01' | 's02' | 's03' | 's04' | 's05' | 's06' | 's07' | 's08' | 's09' | 's10';

export type SceneTiming = {id: SceneId; frames: number; voiceFrom: number};

/** Durées par défaut (avant génération de la voix) : celles du scénario. */
const DEFAULTS: Record<SceneId, number> = {
  s01: 11,
  s02: 10,
  s03: 17,
  s04: 9,
  s05: 21,
  s06: 12,
  s07: 28,
  s08: 14,
  s09: 14,
  s10: 8,
};

export const SCENE_IDS = Object.keys(DEFAULTS) as SceneId[];

export function defaultTimings(): SceneTiming[] {
  return SCENE_IDS.map((id) => ({id, frames: DEFAULTS[id] * FPS, voiceFrom: 15}));
}

/**
 * Calage des scènes sur la voix (public/voice/timing.json, écrit par
 * scripts/voice.py). Sans voix générée : durées du scénario, vidéo muette.
 */
export async function loadTimings(): Promise<{scenes: SceneTiming[]; hasVoice: boolean}> {
  try {
    const res = await fetch(staticFile('voice/timing.json'));
    if (!res.ok) throw new Error(String(res.status));
    const json = (await res.json()) as {scenes: SceneTiming[]};
    const byId = new Map(json.scenes.map((s) => [s.id, s]));
    return {
      scenes: defaultTimings().map((d) => {
        const s = byId.get(d.id);
        // Durée calculée par scripts/voice.py : voix + respiration, avec un minimum par scène.
        return s ? {id: d.id, frames: s.frames, voiceFrom: s.voiceFrom} : d;
      }),
      hasVoice: true,
    };
  } catch {
    return {scenes: defaultTimings(), hasVoice: false};
  }
}
