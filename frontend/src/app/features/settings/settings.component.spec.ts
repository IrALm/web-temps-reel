import {HttpErrorResponse} from '@angular/common/http';
import {CUSTOM_ELEMENTS_SCHEMA, signal} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {FormsModule} from '@angular/forms';
import type {RestaurantConfig, UserRole} from '@resto/shared';
import {AuthService} from '../../core/services/auth.service';
import {RestaurantService} from '../../core/services/restaurant.service';
import {SettingsComponent} from './settings.component';

const CONFIG = {
  name: 'Brasserie du Marché',
  logoUrl: '/logos/logo-cloche.png',
  salleAnnounceDelaySec: 60,
  levels: [],
  stations: [
    {id: 'chaud', name: 'Chaud', position: 0, warnMinutes: 8, lateMinutes: 15},
    {id: 'bar', name: 'Bar', position: 1, warnMinutes: 3, lateMinutes: 6},
  ],
} as unknown as RestaurantConfig;

describe('SettingsComponent (réglages du restaurant)', () => {
  let fixture: ComponentFixture<SettingsComponent>;
  let el: HTMLElement;
  let restaurant: {
    load: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    uploadLogo: ReturnType<typeof vi.fn>;
  };

  async function render(role: UserRole = 'manager', {loadFails = false} = {}) {
    restaurant = {
      load: loadFails
        ? vi.fn().mockRejectedValue(new HttpErrorResponse({status: 0}))
        : vi.fn().mockResolvedValue(structuredClone(CONFIG)),
      update: vi.fn().mockResolvedValue(CONFIG),
      uploadLogo: vi.fn().mockResolvedValue('/uploads/logo-1.png'),
    };
    TestBed.configureTestingModule({
      providers: [
        {provide: AuthService, useValue: {user: signal({id: 'u', name: 'U', role})}},
        {provide: RestaurantService, useValue: restaurant},
      ],
    });
    TestBed.overrideComponent(SettingsComponent, {set: {imports: [FormsModule], schemas: [CUSTOM_ELEMENTS_SCHEMA]}});
    fixture = TestBed.createComponent(SettingsComponent);
    el = fixture.nativeElement;
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  const input = (selector: string) => el.querySelector<HTMLInputElement>(selector)!;
  const banner = () => el.querySelector('.banner');
  async function type(selector: string, value: string) {
    const field = input(selector);
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }
  async function save() {
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  }
  async function chooseFile(file: File) {
    const field = input('input[type="file"]');
    Object.defineProperty(field, 'files', {value: [file], configurable: true});
    field.dispatchEvent(new Event('change'));
    await fixture.whenStable();
  }

  it('est réservé au responsable', async () => {
    await render('waiter');
    expect(el.textContent).toContain('Les réglages du restaurant sont réservés au responsable.');
    expect(el.querySelector('form')).toBeNull();
  });

  it('pré-remplit le formulaire avec la configuration (rechargée depuis le serveur)', async () => {
    await render();

    expect(restaurant.load).toHaveBeenCalledWith(true);
    expect(input('input[name="name"]').value).toBe('Brasserie du Marché');
    expect(input('input[aria-label="Nom du poste 2"]').value).toBe('Bar');
    expect(input('input[aria-label="Chaud, retard après (minutes)"]').value).toBe('15');
    expect(el.querySelector<HTMLSelectElement>('select[name="delay"]')!.value).toContain('60');
    expect(el.querySelector<HTMLImageElement>('.logo-preview img')!.getAttribute('src')).toBe('/logos/logo-cloche.png');
  });

  it('affiche une erreur si la configuration ne se charge pas', async () => {
    await render('manager', {loadFails: true});

    expect(banner()!.textContent).toContain('Serveur injoignable, vérifiez la connexion.');
  });

  describe('logo', () => {
    it('choisit un logo proposé ou le retire', async () => {
      await render();

      el.querySelector<HTMLButtonElement>('[aria-label="Logo Toque"]')!.click();
      await fixture.whenStable();
      expect(el.querySelector('.logo-preview img')!.getAttribute('src')).toBe('/logos/logo-toque.png');

      [...el.querySelectorAll<HTMLButtonElement>('button')]
        .find((b) => b.textContent!.includes('Retirer le logo'))!
        .click();
      await fixture.whenStable();
      expect(el.querySelector('.logo-preview')!.textContent).toContain('Aucun logo');
    });

    it('téléverse une image et la montre en aperçu, à valider par l’enregistrement', async () => {
      await render();

      await chooseFile(new File(['png'], 'logo.png', {type: 'image/png'}));

      expect(restaurant.uploadLogo).toHaveBeenCalled();
      expect(el.querySelector('.logo-preview img')!.getAttribute('src')).toBe('/uploads/logo-1.png');
      expect(banner()!.textContent).toContain('Logo téléversé. Enregistrez pour l’appliquer.');
      expect(restaurant.update).not.toHaveBeenCalled();
    });

    // Fichiers créés à la demande : un libellé dans le titre, pas l'objet (3 Mo).
    it.each([
      ['un SVG', () => new File(['<svg/>'], 'logo.svg', {type: 'image/svg+xml'}), 'Format non pris en charge'],
      [
        'une image de plus de 2 Mo',
        () => new File([new Uint8Array(3 * 1024 * 1024)], 'gros.png', {type: 'image/png'}),
        'Image trop lourde : 2 Mo maximum.',
      ],
    ])('refuse %s sans rien envoyer', async (_label, makeFile, message) => {
      await render();

      await chooseFile(makeFile());

      expect(restaurant.uploadLogo).not.toHaveBeenCalled();
      expect(banner()!.textContent).toContain(message);
      expect(banner()!.classList).toContain('error');
    });

    it('explique un refus du serveur', async () => {
      await render();
      restaurant.uploadLogo.mockRejectedValue(
        new HttpErrorResponse({
          status: 400,
          error: {message: 'Format non pris en charge : utilisez PNG, JPEG ou WebP.'},
        }),
      );

      await chooseFile(new File(['x'], 'logo.png', {type: 'image/png'}));

      expect(banner()!.textContent).toContain('utilisez PNG, JPEG ou WebP.');
    });
  });

  describe('enregistrement', () => {
    it('envoie le nom, le logo, le délai et les seuils (convertis en nombres)', async () => {
      await render();
      await type('input[name="name"]', '  Chez Alice  ');
      await type('input[aria-label="Bar, attention après (minutes)"]', '2');

      await save();

      expect(restaurant.update).toHaveBeenCalledWith({
        name: 'Chez Alice',
        logoUrl: '/logos/logo-cloche.png',
        salleAnnounceDelaySec: 60,
        stations: [
          {id: 'chaud', name: 'Chaud', warnMinutes: 8, lateMinutes: 15},
          {id: 'bar', name: 'Bar', warnMinutes: 2, lateMinutes: 6},
        ],
      });
      expect(banner()!.textContent).toContain('Réglages enregistrés.');
    });

    it('refuse un seuil de retard qui ne dépasse pas celui d’attention', async () => {
      await render();
      await type('input[aria-label="Bar, retard après (minutes)"]', '3');

      await save();

      expect(restaurant.update).not.toHaveBeenCalled();
      expect(banner()!.textContent).toContain('Poste « Bar » : le seuil de retard doit dépasser celui d’attention.');
    });

    it('exige un nom de restaurant', async () => {
      await render();
      await type('input[name="name"]', '   ');

      await save();

      expect(restaurant.update).not.toHaveBeenCalled();
      expect(banner()!.textContent).toContain('Indiquez le nom du restaurant.');
    });

    it('affiche l’erreur du serveur et réactive le bouton', async () => {
      await render();
      restaurant.update.mockRejectedValue(new HttpErrorResponse({status: 403}));

      await save();

      expect(banner()!.textContent).toContain("Votre rôle ne permet pas d'effectuer cette action.");
      expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
    });

    it('ferme le message', async () => {
      await render();
      await save();

      el.querySelector<HTMLButtonElement>('.banner-close')!.click();
      await fixture.whenStable();

      expect(banner()).toBeNull();
    });
  });
});
