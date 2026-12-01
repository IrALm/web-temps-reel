import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {defineConfig} from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

/**
 * Tests d'intégration : l'application Nest complète contre un vrai PostgreSQL.
 *
 * La base vient de TEST_DATABASE_URL, sinon de `docker-compose.test.yml`
 * (port 5434, données en mémoire). Elle est vidée à chaque lancement :
 * ne jamais pointer vers la base de développement (voir test/global-setup.ts).
 */
const databaseUrl = process.env.TEST_DATABASE_URL ?? 'postgresql://test:test@localhost:5434/resto_test';
// Lu par le globalSetup (même processus) et hérité par les workers.
process.env.DATABASE_URL = databaseUrl;

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.int-spec.ts'],
    globalSetup: ['test/global-setup.ts'],
    env: {
      DATABASE_URL: databaseUrl,
      JWT_SECRET: process.env.JWT_SECRET ?? 'integration-tests-only',
      // Logos téléversés pendant les tests : jamais dans frontend/public/uploads.
      UPLOADS_DIR: join(tmpdir(), 'kitchup-test-uploads'),
    },
    // Une seule base partagée : les fichiers s'exécutent l'un après l'autre.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
    // Couverture de référence du backend (l'application complète est montée).
    // Activée par `npm run test:int:ci` ; les seuils bloquent toute régression.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts', 'src/main.ts'],
      reporter: ['text-summary', 'json-summary', 'text', 'html', 'lcov'],
      reportsDirectory: 'coverage/integration',
      thresholds: {lines: 95, statements: 95, functions: 95, branches: 80},
    },
  },
});
