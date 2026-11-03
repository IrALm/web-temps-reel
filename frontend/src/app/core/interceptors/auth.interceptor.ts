import {HttpErrorResponse, HttpInterceptorFn} from '@angular/common/http';
import {inject} from '@angular/core';
import {catchError, from, switchMap, throwError} from 'rxjs';
import {AuthService} from '../services/auth.service';

/** Appels d'authentification eux-mêmes : jamais de refresh automatique (sinon boucle). */
const NO_REFRESH = ['/auth/login', '/auth/refresh', '/auth/logout'];

/**
 * Les cookies partent tout seuls (même origine). Sur un 401, l'intercepteur
 * tente une fois un refresh puis rejoue la requête ; si le refresh échoue, la
 * session est perdue et l'utilisateur revient à l'écran de connexion.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);

  return next(req).pipe(
    catchError((error: unknown) => {
      const canRefresh =
        error instanceof HttpErrorResponse &&
        error.status === 401 &&
        !NO_REFRESH.some((path) => req.url.includes(path));
      if (!canRefresh) {
        return throwError(() => error);
      }
      return from(auth.refresh()).pipe(
        switchMap((ok) => {
          if (!ok) {
            auth.sessionExpired();
            return throwError(() => error);
          }
          return next(req);
        }),
      );
    }),
  );
};
