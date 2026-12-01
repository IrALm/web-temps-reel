import {isPlatformBrowser} from '@angular/common';
import {Component, DestroyRef, PLATFORM_ID, computed, inject, input, signal} from '@angular/core';

/** Événement non standard (Chrome, Edge, Android) qui permet d'ouvrir la fenêtre d'installation. */
type InstallPromptEvent = Event & {prompt: () => Promise<void>; userChoice: Promise<{outcome: string}>};

export type Device = 'ios' | 'android' | 'desktop';
export type Browser = 'safari' | 'chrome' | 'edge' | 'firefox' | 'samsung' | 'opera' | 'autre';

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  // Capturé au plus tôt (l'événement peut arriver avant l'affichage du bouton).
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    listeners.forEach((fn) => fn());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    try {
      localStorage.setItem(INSTALLED_KEY, '1');
    } catch {
      /* stockage indisponible */
    }
    listeners.forEach((fn) => fn());
  });
}

const DISMISS_KEY = 'kitchup-install-dismissed';
const INSTALLED_KEY = 'kitchup-installed';
/** Après « Plus tard », le popup ne revient pas avant 7 jours. */
const DISMISS_MS = 7 * 24 * 3600 * 1000;
/** Délai avant l'ouverture du popup, pour laisser la page s'afficher. */
const POPUP_DELAY_MS = 2500;

/** Identifie l'appareil et le navigateur à partir du user-agent. */
export function detectDevice(ua: string, touchPoints: number): {device: Device; browser: Browser} {
  const ios = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && touchPoints > 1);
  const device: Device = ios ? 'ios' : /Android/i.test(ua) ? 'android' : 'desktop';
  let browser: Browser = 'autre';
  if (/SamsungBrowser/i.test(ua)) browser = 'samsung';
  else if (/EdgiOS|EdgA|Edg\//.test(ua)) browser = 'edge';
  else if (/OPR\/|OPiOS/.test(ua)) browser = 'opera';
  else if (/FxiOS|Firefox\//.test(ua)) browser = 'firefox';
  else if (/CriOS|Chrome\//.test(ua)) browser = 'chrome';
  else if (/Safari\//.test(ua)) browser = 'safari';
  return {device, browser};
}

/**
 * Installation de KitchUp, adaptée à l'appareil détecté :
 * - `button` / `hero` : bouton « Installer l'application » ;
 * - `popup` : fenêtre proposée automatiquement à l'arrivée si l'app n'est pas installée
 *   (« Plus tard » la masque 7 jours).
 * Ordinateur et Android (Chrome, Edge, Samsung) : fenêtre d'installation native.
 * iPhone, iPad, Firefox… : marche à suivre propre au navigateur.
 * Rien n'est affiché quand l'app tourne déjà installée.
 */
@Component({
  selector: 'app-install-prompt',
  templateUrl: './install-prompt.component.html',
  styleUrl: './install-prompt.component.css',
})
export class InstallPromptComponent {
  private readonly browserPlatform = isPlatformBrowser(inject(PLATFORM_ID));
  readonly variant = input<'button' | 'hero' | 'popup'>('button');

  protected readonly canPrompt = signal(false);
  protected readonly installed = signal(false);
  protected readonly device = signal<Device>('desktop');
  protected readonly browser = signal<Browser>('autre');
  /** Popup automatique ouvert. */
  protected readonly popupOpen = signal(false);
  /** Marche à suivre manuelle ouverte. */
  protected readonly showHelp = signal(false);

  /** Installation possible (native ou manuelle) sur cet appareil. */
  protected readonly installable = computed(() => {
    if (this.installed()) return false;
    if (this.canPrompt()) return true;
    const d = this.device();
    const b = this.browser();
    if (d === 'ios') return true; // Safari et, depuis iOS 16.4, les autres navigateurs via Partager
    if (d === 'android') return b === 'firefox' || b === 'opera' || b === 'samsung' || b === 'chrome' || b === 'edge';
    return false; // ordinateur : seulement si le navigateur propose l'installation (Chrome, Edge)
  });

  protected readonly deviceLabel = computed(
    () =>
      ({ios: 'votre iPhone ou iPad', android: 'votre téléphone Android', desktop: 'votre ordinateur'})[this.device()],
  );

  constructor() {
    if (!this.browserPlatform) return;
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (navigator as Navigator & {standalone?: boolean}).standalone === true;
    this.installed.set(standalone);
    const info = detectDevice(navigator.userAgent, navigator.maxTouchPoints ?? 0);
    this.device.set(info.device);
    this.browser.set(info.browser);

    const sync = () => {
      this.canPrompt.set(!!deferred);
      if (!deferred && this.readFlag(INSTALLED_KEY)) this.popupOpen.set(false);
    };
    sync();
    listeners.add(sync);

    const timer = setTimeout(() => this.maybeOpenPopup(), POPUP_DELAY_MS);
    inject(DestroyRef).onDestroy(() => {
      listeners.delete(sync);
      clearTimeout(timer);
    });
  }

  private maybeOpenPopup(): void {
    if (this.variant() !== 'popup' || !this.installable()) return;
    // Installée depuis ce navigateur (sauf si le navigateur propose à nouveau l'installation : elle a été désinstallée).
    if (this.readFlag(INSTALLED_KEY) && !this.canPrompt()) return;
    const dismissed = Number(this.readFlag(DISMISS_KEY) ?? 0);
    if (Date.now() - dismissed < DISMISS_MS) return;
    this.popupOpen.set(true);
  }

  protected later(): void {
    this.popupOpen.set(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* stockage indisponible */
    }
  }

  protected async install(): Promise<void> {
    if (!deferred) {
      this.popupOpen.set(false);
      this.showHelp.set(true);
      return;
    }
    const ev = deferred;
    await ev.prompt();
    const choice = await ev.userChoice;
    deferred = null;
    this.canPrompt.set(false);
    this.popupOpen.set(false);
    if (choice.outcome === 'accepted') this.installed.set(true);
    else this.later();
  }

  private readFlag(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
}
