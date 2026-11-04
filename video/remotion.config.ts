import path from 'node:path';
import {Config} from '@remotion/cli/config';

Config.setVideoImageFormat('jpeg');
Config.setJpegQuality(92);
// La salle 3D (WebGL) a besoin d'un vrai rendu GPU dans Chrome sans interface.
Config.setChromiumOpenGlRenderer('angle');

// La scène 3D est importée telle quelle depuis le frontend : on lui fournit
// le Three.js de ce projet (une seule copie) et les types partagés.
Config.overrideWebpackConfig((config) => ({
  ...config,
  resolve: {
    ...config.resolve,
    alias: {
      ...(config.resolve?.alias ?? {}),
      three: path.resolve(process.cwd(), 'node_modules/three'),
      '@resto/shared': path.resolve(process.cwd(), '../shared/src'),
    },
  },
}));
