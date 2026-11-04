/** Réglages de la vidéo à adapter avant le rendu final. */
export const VIDEO_CONFIG = {
  /** Adresse affichée sous « Essayez la démo » ; vide = non affichée. */
  siteUrl: '',
  /**
   * Musique de fond (fichier dans public/, ex. 'music.mp3') ; `null` = pas de musique.
   * Piste libre de droits, par exemple depuis la bibliothèque audio de YouTube.
   */
  music: 'music.mp3' as string | null,
  /** Volume de la musique sous la voix (0 à 1). */
  musicVolume: 0.12,
};
