import {ComponentFixture, TestBed} from '@angular/core/testing';
import {SwUpdate, type VersionEvent} from '@angular/service-worker';
import {Subject} from 'rxjs';
import {UpdateBannerComponent} from './update-banner.component';

describe('UpdateBannerComponent (nouvelle version de la PWA)', () => {
  let fixture: ComponentFixture<UpdateBannerComponent>;
  let el: HTMLElement;
  let versions: Subject<VersionEvent>;
  let sw: {isEnabled: boolean; versionUpdates: Subject<VersionEvent>; checkForUpdate: ReturnType<typeof vi.fn>};

  async function render(isEnabled = true) {
    versions = new Subject();
    sw = {isEnabled, versionUpdates: versions, checkForUpdate: vi.fn().mockResolvedValue(false)};
    TestBed.configureTestingModule({providers: [{provide: SwUpdate, useValue: sw}]});
    fixture = TestBed.createComponent(UpdateBannerComponent);
    el = fixture.nativeElement;
    await fixture.whenStable();
  }

  const ready = () =>
    versions.next({
      type: 'VERSION_READY',
      currentVersion: {hash: 'a'},
      latestVersion: {hash: 'b'},
    } as VersionEvent);

  it('reste caché tant qu’aucune version n’est prête', async () => {
    await render();
    versions.next({type: 'VERSION_DETECTED', version: {hash: 'b'}} as VersionEvent);
    await fixture.whenStable();

    expect(el.querySelector('[role="status"]')).toBeNull();
  });

  it('propose la mise à jour quand la nouvelle version est téléchargée, sans recharger d’office', async () => {
    await render();
    ready();
    await fixture.whenStable();

    expect(el.querySelector('[role="status"]')!.textContent).toContain(
      'Une nouvelle version de KitchUp est disponible.',
    );
  });

  it('« Plus tard » referme le bandeau', async () => {
    await render();
    ready();
    await fixture.whenStable();

    el.querySelector<HTMLButtonElement>('button[aria-label="Plus tard"]')!.click();
    await fixture.whenStable();

    expect(el.querySelector('[role="status"]')).toBeNull();
  });

  it('vérifie s’il existe une nouvelle version au retour sur l’onglet', async () => {
    await render();

    document.dispatchEvent(new Event('visibilitychange'));

    expect(sw.checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it('ne fait rien sans service worker (développement, navigateur sans support)', async () => {
    await render(false);
    document.dispatchEvent(new Event('visibilitychange'));

    expect(sw.checkForUpdate).not.toHaveBeenCalled();
  });
});
