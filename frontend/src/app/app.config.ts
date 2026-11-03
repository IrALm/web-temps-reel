import {ApplicationConfig, LOCALE_ID, isDevMode, provideBrowserGlobalErrorListeners} from '@angular/core';
import {provideServiceWorker} from '@angular/service-worker';
import {registerLocaleData} from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import {provideRouter} from '@angular/router';
import {provideHttpClient, withFetch, withInterceptors} from '@angular/common/http';

import {routes} from './app.routes';
import {provideClientHydration, withEventReplay} from '@angular/platform-browser';
import {authInterceptor} from './core/interceptors/auth.interceptor';

// Dates (« mardi 3 novembre ») et montants (« 12,50 € ») au format français.
registerLocaleData(localeFr);

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideClientHydration(withEventReplay()),
    provideHttpClient(withFetch(), withInterceptors([authInterceptor])),
    {provide: LOCALE_ID, useValue: 'fr'},
    // PWA : application installable (ordinateur, Android, iPhone) et coquille disponible hors ligne.
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
