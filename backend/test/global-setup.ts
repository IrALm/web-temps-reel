import { execSync } from 'node:child_process';
import { resetDatabase } from './helpers/database.js';

/**
 * Prépare la base de test une seule fois avant tous les fichiers :
 * migrations (`migrate deploy`, jamais `migrate dev`), remise à zéro, seed.
 */
export default async function setup() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL manquant pour les tests d’intégration.');

  // Garde-fou : ces tests effacent toutes les données. On refuse toute base
  // dont le nom ne contient pas « test » (la base de dev, par exemple).
  const dbName = new URL(url).pathname.slice(1);
  if (!/test/i.test(dbName)) {
    throw new Error(`Base « ${dbName} » refusée : le nom d’une base de test doit contenir « test ».`);
  }

  const run = (command: string) =>
    execSync(command, { stdio: 'inherit', env: { ...process.env, DATABASE_URL: url } });

  run('npx prisma migrate deploy');
  await resetDatabase();
  run('node prisma/seed.js');
}
