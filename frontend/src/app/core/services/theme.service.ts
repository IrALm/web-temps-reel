import {DOCUMENT, isPlatformBrowser} from '@angular/common';
import {Injectable, PLATFORM_ID, computed, inject, signal} from '@angular/core';

export type ThemeMode = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'rc-theme';

/**
 * Apparence choisie par l'utilisateur : système, clair ou sombre.
 * Le choix est mémorisé sur l'appareil et appliqué via `data-theme` sur
 * <html> ; un script dans index.html l'applique dès le premier rendu.
 */
@Injectable({providedIn: 'root'})
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly systemDark = signal(false);

  readonly mode = signal<ThemeMode>('system');
  /** Thème effectivement affiché. */
  readonly isDark = computed(() =>
    this.mode() === 'system' ? this.systemDark() : this.mode() === 'dark',
  );

  constructor() {
    if (!this.browser) return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    this.systemDark.set(media.matches);
    media.addEventListener('change', (e) => this.systemDark.set(e.matches));
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(STORAGE_KEY);
    } catch {
      /* stockage indisponible (navigation privée) : on reste sur « système » */
    }
    this.apply(saved === 'light' || saved === 'dark' ? saved : 'system', false);
  }

  set(mode: ThemeMode): void {
    this.apply(mode, true);
  }

  /** Bascule clair ↔ sombre depuis le thème affiché. */
  toggle(): void {
    this.set(this.isDark() ? 'light' : 'dark');
  }

  private apply(mode: ThemeMode, persist: boolean): void {
    this.mode.set(mode);
    const root = this.document.documentElement;
    if (mode === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', mode);
    if (!persist) return;
    try {
      if (mode === 'system') localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      /* ignoré */
    }
  }
}
