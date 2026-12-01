import type {APIRequestContext} from '@playwright/test';
import {authFile, expect, test} from './support';

/**
 * Renomme le restaurant et change son logo : ce fichier tourne dans un projet
 * Playwright à part, après tous les autres (voir playwright.config.ts), puis
 * remet la configuration d'origine.
 */

/** PNG valide de 1 × 1 pixel (le serveur reconnaît le format à sa signature). */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64',
);

// Un seul worker : sinon chaque worker exécute son propre afterAll, qui remettrait
// le nom d'origine pendant qu'un autre test vérifie le nouveau.
test.describe.configure({mode: 'serial'});

let original: {name: string; logoUrl: string | null};
let manager: APIRequestContext;

test.beforeAll(async ({playwright, baseURL}) => {
  manager = await playwright.request.newContext({baseURL, storageState: authFile('manager')});
  const config = await (await manager.get('/api/restaurant')).json();
  original = {name: config.name, logoUrl: config.logoUrl};
});

test.afterAll(async () => {
  await manager.patch('/api/restaurant', {data: original});
  await manager.dispose();
});

test('le responsable renomme le restaurant, téléverse un logo, et la page de connexion suit', async ({as, browser}) => {
  const name = `Brasserie E2E ${Date.now() % 100000}`;
  const page = await as('manager');
  await page.goto('/reglages');

  const nameField = page.locator('input[name="name"]');
  await expect(nameField).toHaveValue(original.name);
  await nameField.fill(name);

  await page.locator('input[type="file"]').setInputFiles({name: 'logo.png', mimeType: 'image/png', buffer: PNG});
  await expect(page.locator('form.settings .banner')).toContainText('Logo téléversé. Enregistrez pour l’appliquer.');
  await expect(page.getByRole('img', {name: 'Logo actuel'})).toHaveAttribute('src', /^\/uploads\/logo-\d+\.png$/);

  await page.getByRole('button', {name: 'Enregistrer les réglages'}).click();
  await expect(page.locator('form.settings .banner')).toContainText('Réglages enregistrés.');

  // Un visiteur non connecté voit le nouveau nom et le nouveau logo (servi par le frontend).
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto('/login');
  await expect(visitor.locator('.resto-name')).toHaveText(name);
  const logo = visitor.locator('img.resto-logo');
  await expect(logo).toHaveAttribute('src', /^\/uploads\/logo-\d+\.png$/);
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
  await visitor.context().close();
});

test('refuse un fichier qui n’est pas une image, sans rien envoyer', async ({as}) => {
  const page = await as('manager');
  await page.goto('/reglages');

  await page
    .locator('input[type="file"]')
    .setInputFiles({name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('pas une image')});

  await expect(page.locator('form.settings .banner')).toContainText('Format non pris en charge');
});

test('signale un seuil de poste incohérent', async ({as}) => {
  const page = await as('manager');
  await page.goto('/reglages');

  const late = page.locator('input[aria-label="Bar, retard après (minutes)"]');
  await late.fill('1');
  await page.getByRole('button', {name: 'Enregistrer les réglages'}).click();

  await expect(page.locator('form.settings .banner')).toContainText(
    'Poste « Bar » : le seuil de retard doit dépasser celui d’attention.',
  );
});
