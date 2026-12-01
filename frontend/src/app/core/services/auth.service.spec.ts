import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {Router, provideRouter} from '@angular/router';
import type {SessionUser} from '@resto/shared';
import {AuthService} from './auth.service';

const STORAGE_KEY = 'resto-commande:session';
const BOB: SessionUser = {id: 'seed-waiter', name: 'Bob Waiter', role: 'waiter'};
const ALICE: SessionUser = {id: 'seed-manager', name: 'Alice Manager', role: 'manager'};

describe('AuthService', () => {
  let http: HttpTestingController;

  function create(): AuthService {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
    return TestBed.inject(AuthService);
  }

  afterEach(() => {
    http.verify();
    localStorage.clear();
    vi.useRealTimers();
  });

  it("démarre sans utilisateur, ou avec celui gardé pour l'affichage", () => {
    expect(create().user()).toBeNull();

    TestBed.resetTestingModule();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(BOB));
    expect(create().user()).toEqual(BOB);
  });

  it('ignore un utilisateur stocké illisible', () => {
    localStorage.setItem(STORAGE_KEY, '{pas du json');
    expect(create().user()).toBeNull();
  });

  it("se connecte, garde l'utilisateur (jamais de token) et ne revérifie pas la session", async () => {
    const auth = create();

    const login = auth.login('Bob Waiter', 'password123');
    const req = http.expectOne('/api/auth/login');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({name: 'Bob Waiter', password: 'password123'});
    req.flush(BOB);

    await expect(login).resolves.toEqual(BOB);
    expect(auth.user()).toEqual(BOB);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual(BOB);
    // La session vient d'être ouverte : pas d'appel à /auth/me.
    await expect(auth.checkSession()).resolves.toBe(true);
  });

  it('laisse remonter un échec de connexion sans rien stocker', async () => {
    const auth = create();

    const login = auth.login('Bob Waiter', 'mauvais');
    http
      .expectOne('/api/auth/login')
      .flush({message: 'Identifiants invalides'}, {status: 401, statusText: 'Unauthorized'});

    await expect(login).rejects.toMatchObject({status: 401});
    expect(auth.user()).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  describe('refresh', () => {
    it("n'envoie qu'une requête quand plusieurs appels arrivent en même temps", async () => {
      const auth = create();

      const first = auth.refresh();
      const second = auth.refresh();
      http.expectOne('/api/auth/refresh').flush(ALICE);

      await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
      // Le rôle a pu changer côté serveur : l'utilisateur est mis à jour.
      expect(auth.user()).toEqual(ALICE);
    });

    it('renvoie false si le refresh est refusé, puis autorise un nouvel essai', async () => {
      const auth = create();

      const failed = auth.refresh();
      http.expectOne('/api/auth/refresh').flush(null, {status: 401, statusText: 'Unauthorized'});
      await expect(failed).resolves.toBe(false);

      const retry = auth.refresh();
      http.expectOne('/api/auth/refresh').flush(BOB);
      await expect(retry).resolves.toBe(true);
    });
  });

  describe('checkSession', () => {
    it('vérifie la session une seule fois par chargement de page', async () => {
      const auth = create();

      const a = auth.checkSession();
      const b = auth.checkSession();
      http.expectOne('/api/auth/me').flush(BOB);

      await expect(Promise.all([a, b])).resolves.toEqual([true, true]);
      await expect(auth.checkSession()).resolves.toBe(true);
      expect(auth.user()).toEqual(BOB);
    });

    it('efface la session locale si le serveur ne la reconnaît plus', async () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(BOB));
      const auth = create();

      const check = auth.checkSession();
      http.expectOne('/api/auth/me').flush(null, {status: 401, statusText: 'Unauthorized'});

      await expect(check).resolves.toBe(false);
      expect(auth.user()).toBeNull();
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    });
  });

  it('se déconnecte localement même si le serveur ne répond pas', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(BOB));
    const auth = create();

    const logout = auth.logout();
    expect(auth.user()).toBeNull();
    http.expectOne('/api/auth/logout').error(new ProgressEvent('error'));

    await expect(logout).resolves.toBeUndefined();
  });

  describe('sessionExpired / recoverSession', () => {
    it("renvoie à l'écran de connexion quand la session est perdue", () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(BOB));
      const auth = create();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

      auth.sessionExpired();

      expect(auth.user()).toBeNull();
      expect(navigate).toHaveBeenCalledWith('/login');
    });

    it('ne navigue pas si personne n’est connecté', () => {
      const auth = create();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');

      auth.sessionExpired();

      expect(navigate).not.toHaveBeenCalled();
    });

    it('recoverSession déconnecte seulement si le refresh échoue', async () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(BOB));
      const auth = create();
      vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

      const ok = auth.recoverSession();
      http.expectOne('/api/auth/refresh').flush(BOB);
      await expect(ok).resolves.toBe(true);
      expect(auth.user()).toEqual(BOB);

      const ko = auth.recoverSession();
      http.expectOne('/api/auth/refresh').flush(null, {status: 401, statusText: 'Unauthorized'});
      await expect(ko).resolves.toBe(false);
      expect(auth.user()).toBeNull();
    });
  });

  it('renouvelle la session toutes les 10 minutes tant que l’utilisateur est connecté', async () => {
    vi.useFakeTimers();
    const auth = create();
    const login = auth.login('Bob Waiter', 'password123');
    http.expectOne('/api/auth/login').flush(BOB);
    await login;

    vi.advanceTimersByTime(10 * 60 * 1000);
    http.expectOne('/api/auth/refresh').flush(BOB);
    await vi.waitFor(() => expect(auth.user()).toEqual(BOB));

    // Après déconnexion, plus aucun renouvellement.
    void auth.logout();
    http.expectOne('/api/auth/logout').flush(null);
    vi.advanceTimersByTime(30 * 60 * 1000);
    http.expectNone('/api/auth/refresh');
  });
});
