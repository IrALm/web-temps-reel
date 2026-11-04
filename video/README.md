# Vidéo de démo KitchUp (motion design)

Projet [Remotion](https://www.remotion.dev) séparé de l'app : la vidéo est écrite en React et rendue en MP4.
Scénario et voix off validés : [SCRIPT.md](SCRIPT.md).

- Les écrans serveur et cuisine sont recréés à l'identique (charte « Ardoise ») et animés.
- La salle 3D est **la vraie scène de l'app** (`frontend/src/app/features/floor/floor-scene.ts`), pilotée image par image par un scénario (`src/scenes/Floor.tsx`).

## Fabriquer la vidéo

```bash
cd video
npm install

# 1. Voix off (Edge TTS, gratuit, sans compte) + calage des scènes + sous-titres
pip install -r scripts/requirements.txt
npm run voice

# 2. Prévisualiser et ajuster dans le navigateur
npm run studio

# 3. Rendu final (1920 × 1080, 30 i/s) → out/kitchup-demo.mp4
npm run render
```

- `npm run render:draft` : rendu rapide en demi-résolution pour vérifier le rythme.
- Les sous-titres sont dans `public/voice/kitchup-demo.srt` (à téléverser sur YouTube).

## Réglages

- `src/config.ts` : adresse du site affichée à la fin, musique de fond (fichier dans `public/`) et son volume.
- `scripts/voice.py` : voix (`VOICE`), débit (`RATE`), prononciation de la marque (`SAY_BRAND`).
- Chaque scène se cale sur la durée de sa phrase ; les animations sont exprimées en fractions de la scène.
