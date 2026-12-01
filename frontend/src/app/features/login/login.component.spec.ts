import {HttpErrorResponse} from '@angular/common/http';
import {CUSTOM_ELEMENTS_SCHEMA, signal} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {FormsModule} from '@angular/forms';
import {Router, RouterLink, provideRouter} from '@angular/router';
import {AuthService} from '../../core/services/auth.service';
import {RestaurantService} from '../../core/services/restaurant.service';
import {LoginComponent} from './login.component';

describe('LoginComponent', () => {
  let fixture: ComponentFixture<LoginComponent>;
  let el: HTMLElement;
  let auth: {login: ReturnType<typeof vi.fn>};
  let navigate: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    auth = {login: vi.fn().mockResolvedValue({id: 'u', name: 'Bob Waiter', role: 'waiter'})};
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {provide: AuthService, useValue: auth},
        {
          provide: RestaurantService,
          useValue: {load: vi.fn().mockResolvedValue({}), name: signal('Brasserie du Port'), logoUrl: signal(null)},
        },
      ],
    });
    // Le bouton d'installation de la PWA n'est pas l'objet de ces tests.
    TestBed.overrideComponent(LoginComponent, {
      set: {imports: [FormsModule, RouterLink], schemas: [CUSTOM_ELEMENTS_SCHEMA]},
    });
    fixture = TestBed.createComponent(LoginComponent);
    el = fixture.nativeElement;
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await fixture.whenStable();
  });

  async function type(name: string, value: string) {
    const input = el.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function submit() {
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  }

  const errorText = () => el.querySelector<HTMLElement>('#login-error')!;

  it('affiche le nom du restaurant', () => {
    expect(el.querySelector('.resto-name')!.textContent).toContain('Brasserie du Port');
  });

  it('exige le nom et le mot de passe sans appeler le serveur', async () => {
    await type('name', 'Bob Waiter');
    await submit();

    expect(errorText().hidden).toBe(false);
    expect(errorText().textContent).toBe('Nom et mot de passe requis.');
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('se connecte puis ouvre les commandes', async () => {
    await type('name', 'Bob Waiter');
    await type('password', 'password123');
    await submit();

    expect(auth.login).toHaveBeenCalledWith('Bob Waiter', 'password123');
    expect(navigate).toHaveBeenCalledWith('/orders');
    expect(errorText().hidden).toBe(true);
  });

  it('affiche « Identifiants invalides » sur un refus', async () => {
    auth.login.mockRejectedValue(new HttpErrorResponse({status: 401}));

    await type('name', 'Bob Waiter');
    await type('password', 'mauvais');
    await submit();

    expect(errorText().textContent).toBe('Identifiants invalides.');
    expect(navigate).not.toHaveBeenCalled();
    expect(el.querySelector('input[name="password"]')!.getAttribute('aria-invalid')).toBe('true');
  });

  it('explique la limite de tentatives (429)', async () => {
    auth.login.mockRejectedValue(new HttpErrorResponse({status: 429}));

    await type('name', 'Bob Waiter');
    await type('password', 'x');
    await submit();

    expect(errorText().textContent).toBe('Trop de tentatives, réessayez dans une minute.');
  });

  it('désactive le bouton pendant la connexion', async () => {
    let finish!: () => void;
    auth.login.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    const button = el.querySelector<HTMLButtonElement>('button[type="submit"]')!;

    await type('name', 'Bob Waiter');
    await type('password', 'password123');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(button.disabled).toBe(true);
    expect(button.textContent!.trim()).toBe('Connexion…');

    finish();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(button.disabled).toBe(false);
    });
    expect(button.textContent!.trim()).toBe('Se connecter');
  });

  it.each([
    ['Alice Manager', 'Responsable'],
    ['Bob Waiter', 'Serveur'],
    ['Chloe Cook', 'Cuisine'],
  ])('indique le rôle détecté pour %s', async (name, role) => {
    await type('name', name);

    expect(el.querySelector('.hint')!.textContent).toContain(`Rôle détecté : ${role}`);
  });

  it("n'indique pas de rôle pour un nom quelconque", async () => {
    await type('name', 'Jean');
    expect(el.querySelector('.hint')).toBeNull();
  });
});
