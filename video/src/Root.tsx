import {Composition} from 'remotion';
import {KitchUpVideo, type KitchUpProps} from './Video';
import {FPS, defaultTimings, loadTimings} from './timing';
import './global.css';

const initial: KitchUpProps = {scenes: defaultTimings(), hasVoice: false};

export const Root: React.FC = () => (
  <Composition
    id="KitchUp"
    component={KitchUpVideo}
    width={1920}
    height={1080}
    fps={FPS}
    durationInFrames={initial.scenes.reduce((sum, s) => sum + s.frames, 0)}
    defaultProps={initial}
    calculateMetadata={async () => {
      const props = await loadTimings();
      return {props, durationInFrames: props.scenes.reduce((sum, s) => sum + s.frames, 0)};
    }}
  />
);
