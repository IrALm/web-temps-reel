import React from 'react';
import {AbsoluteFill, Audio, Sequence, Series, interpolate, staticFile, useVideoConfig} from 'remotion';
import {VIDEO_CONFIG} from './config';
import {S07Floor} from './scenes/Floor';
import {S01Hook, S02Promise} from './scenes/Intro';
import {S05Kitchen} from './scenes/Kitchen';
import {S08Team, S09Config, S10Outro} from './scenes/Outro';
import {S03Waiter, S04Realtime, S06Ready} from './scenes/Service';
import type {SceneId, SceneTiming} from './timing';
import {SceneFade} from './ui/kit';

export type KitchUpProps = {scenes: SceneTiming[]; hasVoice: boolean};

const SCENES: Record<SceneId, React.FC<{dur: number}>> = {
  s01: S01Hook,
  s02: S02Promise,
  s03: S03Waiter,
  s04: S04Realtime,
  s05: S05Kitchen,
  s06: S06Ready,
  s07: S07Floor,
  s08: S08Team,
  s09: S09Config,
  s10: S10Outro,
};

/** La vidéo : les dix scènes à la suite, chacune avec sa phrase de voix off. */
export const KitchUpVideo: React.FC<KitchUpProps> = ({scenes, hasVoice}) => {
  const {durationInFrames: total, fps} = useVideoConfig();
  // Musique : fondu d'entrée (1 s) et de sortie (3 s), sous la voix.
  const musicVolume = (f: number) =>
    interpolate(f, [0, fps, total - 3 * fps, total], [0, VIDEO_CONFIG.musicVolume, VIDEO_CONFIG.musicVolume, 0], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
  return (
  <AbsoluteFill style={{background: '#0b0f15'}}>
    <Series>
      {scenes.map(({id, frames, voiceFrom}) => {
        const Scene = SCENES[id];
        return (
          <Series.Sequence key={id} durationInFrames={frames} name={id}>
            <SceneFade dur={frames}>
              <Scene dur={frames} />
            </SceneFade>
            {hasVoice && (
              <Sequence from={voiceFrom} name={`voix ${id}`}>
                <Audio src={staticFile(`voice/${id}.mp3`)} />
              </Sequence>
            )}
          </Series.Sequence>
        );
      })}
    </Series>
    {VIDEO_CONFIG.music && <Audio src={staticFile(VIDEO_CONFIG.music)} volume={musicVolume} loop />}
  </AbsoluteFill>
  );
};
