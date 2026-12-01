import {isPlatformBrowser} from '@angular/common';
import {Component, DestroyRef, PLATFORM_ID, inject, signal} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {SwUpdate, type VersionReadyEvent} from '@angular/service-worker';
import {filter} from 'rxjs';

/** Vérification d'une nouvelle version : au retour sur l'onglet, et toutes les 10 minutes. */
const CHECK_EVERY_MS = 10 * 60 * 1000;

/**
 * PWA : le service worker garde l'ancienne version en cache tant que l'app
 * reste ouverte. Dès qu'une nouvelle version est téléchargée, ce bandeau
 * propose de l'activer. Pas de rechargement automatique : un serveur en
 * pleine prise de commande perdrait son panier.
 */
@Component({
  selector: 'app-update-banner',
  template: `
    @if (ready()) {
      <div class="upd" role="status">
        <svg class="i" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
          <path d="M21 3v5h-5" />
        </svg>
        <span>Une nouvelle version de KitchUp est disponible.</span>
        <button type="button" class="btn primary sm" (click)="apply()">Mettre à jour</button>
        <button type="button" class="upd-x" (click)="ready.set(false)" aria-label="Plus tard">×</button>
      </div>
    }
  `,
  styles: `
    .upd {
      position: fixed;
      left: 50%;
      bottom: max(16px, env(safe-area-inset-bottom));
      z-index: 1000;
      transform: translateX(-50%);
      display: flex;
      align-items: center;
      gap: 12px;
      width: max-content;
      max-width: calc(100vw - 32px);
      padding: 10px 10px 10px 16px;
      border-radius: 14px;
      background: var(--fg);
      color: var(--bg);
      box-shadow: var(--shadow);
      font-size: 14px;
      font-weight: 600;
    }
    .upd-x {
      width: 36px;
      height: 36px;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: inherit;
      font-size: 20px;
      cursor: pointer;
    }
    @media (max-width: 900px) {
      /* Au-dessus de la barre d'onglets mobile. */
      .upd {
        bottom: calc(76px + env(safe-area-inset-bottom));
      }
    }
  `,
})
export class UpdateBannerComponent {
  private readonly sw = inject(SwUpdate);
  protected readonly ready = signal(false);

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID)) || !this.sw.isEnabled) return;
    this.sw.versionUpdates
      .pipe(
        filter((e): e is VersionReadyEvent => e.type === 'VERSION_READY'),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.ready.set(true));

    const check = () => void this.sw.checkForUpdate().catch(() => {});
    const timer = setInterval(check, CHECK_EVERY_MS);
    const onVisible = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    });
  }

  protected async apply(): Promise<void> {
    try {
      await this.sw.activateUpdate();
    } finally {
      document.location.reload();
    }
  }
}
