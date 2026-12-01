import {TestBed} from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  Router,
  RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';
import type {SessionUser} from '@resto/shared';
import {AuthService} from '../services/auth.service';
import {authGuard} from './auth.guard';

const BOB: SessionUser = {id: 'seed-waiter', name: 'Bob Waiter', role: 'waiter'};

describe('authGuard', () => {
  function setup(user: SessionUser | null, sessionValid = true) {
    const auth = {user: () => user, checkSession: vi.fn().mockResolvedValue(sessionValid)};
    TestBed.configureTestingModule({
      providers: [provideRouter([]), {provide: AuthService, useValue: auth}],
    });
    const run = () =>
      TestBed.runInInjectionContext(() =>
        authGuard({} as ActivatedRouteSnapshot, {url: '/orders'} as RouterStateSnapshot),
      );
    return {auth, run, router: TestBed.inject(Router)};
  }

  it('laisse passer un utilisateur dont la session est valide', async () => {
    const {run} = setup(BOB, true);

    await expect(run()).resolves.toBe(true);
  });

  it('renvoie vers /login sans appeler le serveur si personne n’est connecté', async () => {
    const {run, auth, router} = setup(null);

    const result = (await run()) as UrlTree;

    expect(router.serializeUrl(result)).toBe('/login');
    expect(auth.checkSession).not.toHaveBeenCalled();
  });

  it('renvoie vers /login si le serveur ne reconnaît plus la session', async () => {
    const {run, router} = setup(BOB, false);

    const result = (await run()) as UrlTree;

    expect(router.serializeUrl(result)).toBe('/login');
  });
});
