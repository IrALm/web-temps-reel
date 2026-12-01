import {defineConfig, devices} from '@playwright/test';

/** Stack lancée par docker-compose.e2e.yml (proxy sur 127.0.0.1:8089). */
const baseURL = process.env.BASE_URL ?? 'http://127.0.0.1:8089';
const CI = !!process.env.CI;

export default defineConfig({
  // Seuls les tests de e2e/tests sont lancés (le projet video/ n'est jamais testé).
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  workers: CI ? 2 : undefined,
  timeout: 30_000,
  expect: {timeout: 10_000},
  reporter: CI ? [['github'], ['html', {open: 'never'}]] : [['list'], ['html', {open: 'never'}]],
  globalSetup: './global-setup.ts',
  use: {
    baseURL,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    // Le service worker (PWA) mettrait en cache des réponses entre deux tests.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {name: 'chromium', use: {...devices['Desktop Chrome']}, testIgnore: [/mobile\.spec/, /settings\.spec/]},
    // Le serveur prend les commandes sur son téléphone.
    {name: 'mobile', use: {...devices['Pixel 7']}, testMatch: /mobile\.spec/},
    // Renomme le restaurant (affiché sur d'autres écrans) : tourne seul, après tous les autres.
    {
      name: 'reglages',
      use: {...devices['Desktop Chrome']},
      testMatch: /settings\.spec/,
      dependencies: ['chromium', 'mobile'],
    },
  ],
});
