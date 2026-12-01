import {HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {firstValueFrom} from 'rxjs';
import {AuthService} from '../services/auth.service';
import {authInterceptor} from './auth.interceptor';

/** Laisse la promesse de refresh se résoudre avant de regarder les requêtes suivantes. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const UNAUTHORIZED = {status: 401, statusText: 'Unauthorized'};

describe('authInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let auth: {refresh: ReturnType<typeof vi.fn>; sessionExpired: ReturnType<typeof vi.fn>};

  beforeEach(() => {
    auth = {refresh: vi.fn().mockResolvedValue(true), sessionExpired: vi.fn()};
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        {provide: AuthService, useValue: auth},
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('laisse passer une réponse normale sans refresh', async () => {
    const result = firstValueFrom(http.get('/api/orders'));
    backend.expectOne('/api/orders').flush([{id: 'o1'}]);

    await expect(result).resolves.toEqual([{id: 'o1'}]);
    expect(auth.refresh).not.toHaveBeenCalled();
  });

  it('sur un 401, rafraîchit la session puis rejoue la requête', async () => {
    const result = firstValueFrom(http.get('/api/orders'));

    backend.expectOne('/api/orders').flush(null, UNAUTHORIZED);
    await settle();
    backend.expectOne('/api/orders').flush([{id: 'o1'}]);

    await expect(result).resolves.toEqual([{id: 'o1'}]);
    expect(auth.refresh).toHaveBeenCalledTimes(1);
    expect(auth.sessionExpired).not.toHaveBeenCalled();
  });

  it('rejoue la requête à l’identique (méthode et corps)', async () => {
    const result = firstValueFrom(
      http.patch('/api/orders/o1/status', {expectedStatus: 'pending', requestedStatus: 'ready'}),
    );

    backend.expectOne('/api/orders/o1/status').flush(null, UNAUTHORIZED);
    await settle();
    const replay = backend.expectOne('/api/orders/o1/status');
    expect(replay.request.method).toBe('PATCH');
    expect(replay.request.body).toEqual({expectedStatus: 'pending', requestedStatus: 'ready'});
    replay.flush({id: 'o1', status: 'ready'});

    await expect(result).resolves.toMatchObject({status: 'ready'});
  });

  it('si le refresh échoue, termine la session et renvoie l’erreur 401 d’origine', async () => {
    auth.refresh.mockResolvedValue(false);
    const result = firstValueFrom(http.get('/api/orders'));

    backend.expectOne('/api/orders').flush(null, UNAUTHORIZED);

    await expect(result).rejects.toBeInstanceOf(HttpErrorResponse);
    await expect(result).rejects.toMatchObject({status: 401});
    expect(auth.sessionExpired).toHaveBeenCalledTimes(1);
  });

  it('ne tente qu’un seul refresh : un 401 sur la requête rejouée remonte tel quel', async () => {
    const result = firstValueFrom(http.get('/api/orders'));

    backend.expectOne('/api/orders').flush(null, UNAUTHORIZED);
    await settle();
    backend.expectOne('/api/orders').flush(null, UNAUTHORIZED);

    await expect(result).rejects.toMatchObject({status: 401});
    expect(auth.refresh).toHaveBeenCalledTimes(1);
  });

  it.each(['/api/auth/login', '/api/auth/refresh', '/api/auth/logout'])(
    'ne rafraîchit jamais sur %s (sinon boucle infinie)',
    async (url) => {
      const result = firstValueFrom(http.post(url, {}));

      backend.expectOne(url).flush(null, UNAUTHORIZED);

      await expect(result).rejects.toMatchObject({status: 401});
      expect(auth.refresh).not.toHaveBeenCalled();
    },
  );

  it.each([403, 409, 500])('ne rafraîchit pas sur un %i', async (status) => {
    const result = firstValueFrom(http.get('/api/orders'));

    backend.expectOne('/api/orders').flush(null, {status, statusText: 'Erreur'});

    await expect(result).rejects.toMatchObject({status});
    expect(auth.refresh).not.toHaveBeenCalled();
  });
});
