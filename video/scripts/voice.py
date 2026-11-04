"""
Voix off de la vidéo KitchUp (Edge TTS : gratuit, sans compte).

Pour chaque scène : un fichier audio public/voice/<scène>.mp3. Puis :
- public/voice/timing.json : durée de chaque scène, calée sur sa voix
  (la vidéo Remotion le lit pour placer les scènes) ;
- public/voice/kitchup-demo.srt : sous-titres de toute la vidéo (YouTube, landing).

Installation : pip install "edge-tts>=7" mutagen
Lancement (depuis video/) : python scripts/voice.py
"""

import asyncio
import json
import math
import re
from pathlib import Path

import edge_tts
from mutagen.mp3 import MP3

VOICE = "fr-FR-HenriNeural"
RATE = "+0%"
PITCH = "-2Hz"
FPS = 30
# Silence avant la voix et respiration après, dans chaque scène (secondes).
PAD_IN = 0.5
PAD_OUT = 0.9

# Prononciation de la marque par la voix ; les sous-titres gardent « KitchUp ».
# À ajuster à l'oreille si besoin (ex. « Kitch'eupe », « Kitch Up »).
SAY_BRAND = "Kitch-Eupe"

# Texte validé (video/SCRIPT.md) et durée minimale de chaque scène pour l'animation.
SCENES = [
    ("s01", 11, "Vendredi soir, vingt heures trente. La salle est pleine, la cuisine s'emballe, un ticket se perd… et un plat refroidit sur la passe."),
    ("s02", 10, "Voici KitchUp : la cuisine connectée. Le téléphone du serveur, l'écran de la cuisine et le plan de salle, synchronisés en temps réel."),
    ("s03", 17, "Côté salle, le serveur prend la commande directement à table. La carte en photos, l'ajout en un geste, les précisions en un clic : sans oignon, bien cuit, sauce à part. Il envoie…"),
    ("s04", 9, "… et la cuisine la reçoit à l'instant même. Pas de papier, pas d'aller-retour, rien ne se perd."),
    ("s05", 21, "En cuisine, l'écran mural se lit à deux mètres. Chaque nouvelle commande est annoncée à voix haute. Une colonne par étape, un écran par poste : chaud, froid, pâtisserie, bar. Et chaque poste a ses propres seuils : quand un plat prend du retard, on le voit tout de suite."),
    ("s06", 12, "Le plat est prêt ? Le serveur est prévenu sur son téléphone : bip, vibration. Il le marque servi, et une erreur reste annulable pendant trente secondes."),
    ("s07", 28, "Et pour le responsable, tout le restaurant en un coup d'œil : un jumeau numérique en 3D. Les clients qui arrivent, le serveur qui prend la commande, la cuisine qui s'active, le plat qui part de la passe jusqu'à la table. Tables libres, occupées, réservées, niveau par niveau. Et si un plat attend trop, la salle est prévenue."),
    ("s08", 14, "Un chat d'équipe intégré. Une connexion qui se rétablit toute seule, sans rien perdre. Et une application qui s'installe sur ordinateur, Android ou iPhone, sans passer par un store."),
    ("s09", 14, "Brasserie, pizzeria ou café de quartier : chacun configure KitchUp à son image. Son nom, son logo, ses étages, ses postes. En mode clair ou sombre, et accessible à tous."),
    ("s10", 8, "KitchUp. Moins d'allers-retours, aucun ticket perdu, des plats servis chauds. Essayez la démo."),
]

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "voice"


async def synth(scene_id: str, text: str) -> list[tuple[float, float, str]]:
    """Génère l'audio d'une scène ; renvoie ses phrases horodatées (secondes)."""
    spoken = text.replace("KitchUp", SAY_BRAND)
    communicate = edge_tts.Communicate(spoken, VOICE, rate=RATE, pitch=PITCH)
    cues: list[tuple[float, float, str]] = []
    with open(OUT / f"{scene_id}.mp3", "wb") as audio:
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio.write(chunk["data"])
            elif chunk["type"] in ("SentenceBoundary", "WordBoundary"):
                start = chunk["offset"] / 1e7
                end = start + chunk["duration"] / 1e7
                cues.append((start, end, chunk["text"].replace(SAY_BRAND, "KitchUp")))
    # Mode « mots » (anciennes versions) : on regroupe les mots en lignes.
    if cues and all(len(c[2].split()) == 1 for c in cues):
        cues = group_words(cues)
    return cues


def group_words(words: list[tuple[float, float, str]]) -> list[tuple[float, float, str]]:
    lines: list[tuple[float, float, str]] = []
    current: list[tuple[float, float, str]] = []
    for w in words:
        current.append(w)
        text = " ".join(x[2] for x in current)
        if len(text) > 70 or re.search(r"[.!?…:]$", w[2]):
            lines.append((current[0][0], current[-1][1], text))
            current = []
    if current:
        lines.append((current[0][0], current[-1][1], " ".join(x[2] for x in current)))
    return lines


def wrap(text: str, width: int = 42) -> str:
    """Sous-titre sur deux lignes au plus."""
    if len(text) <= width:
        return text
    words = text.split()
    best = len(words) // 2
    best_gap = 10**9
    for i in range(1, len(words)):
        gap = abs(len(" ".join(words[:i])) - len(" ".join(words[i:])))
        if gap < best_gap:
            best, best_gap = i, gap
    return " ".join(words[:best]) + "\n" + " ".join(words[best:])


def srt_time(seconds: float) -> str:
    ms = int(round(seconds * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02}:{m:02}:{s:02},{ms:03}"


async def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    timing = []
    subtitles = []
    offset = 0.0
    for scene_id, minimum, text in SCENES:
        print(f"Voix {scene_id}…")
        cues = await synth(scene_id, text)
        length = MP3(OUT / f"{scene_id}.mp3").info.length
        frames = math.ceil(max(minimum, PAD_IN + length + PAD_OUT) * FPS)
        timing.append({"id": scene_id, "frames": frames, "voiceFrom": round(PAD_IN * FPS), "voiceSeconds": round(length, 2)})
        for start, end, line in cues:
            subtitles.append((offset + PAD_IN + start, offset + PAD_IN + end, line))
        offset += frames / FPS

    (OUT / "timing.json").write_text(json.dumps({"fps": FPS, "scenes": timing}, indent=2), encoding="utf-8")
    srt = []
    for i, (start, end, line) in enumerate(subtitles, 1):
        srt.append(f"{i}\n{srt_time(start)} --> {srt_time(end)}\n{wrap(line)}\n")
    (OUT / "kitchup-demo.srt").write_text("\n".join(srt), encoding="utf-8")
    print(f"Terminé : {len(SCENES)} scènes, {offset:.1f} s au total.")


if __name__ == "__main__":
    asyncio.run(main())
