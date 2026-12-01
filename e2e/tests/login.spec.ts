import { PASSWORD, expect, test } from './support';

/**
 * Les deux seules connexions par l'interface de toute la suite (3 autres dans
 * global-setup.ts) : la limite est de 5 par minute et par IP, donc pas de
 * nouvelle tentative automatique ici.
 */
test.describe.configure({ retries: 0 });

test('connexion, navigation protégée puis déconnexion', async ({ page }) => {
  await page.goto('/login');
  await expect(page.locator('.resto-name')).toHaveText('Brasserie du Marché');

  await page.getByLabel('Nom').fill('Inès Waiter');
  await expect(page.getByText('Rôle détecté : Serveur')).toBeVisible();
  await page.getByLabel('Mot de passe').fill(PASSWORD);
  await page.getByRole('button', { name: 'Se connecter' }).click();

  await expect(page).toHaveURL(/\/orders$/);
  await expect(page.getByRole('heading', { name: 'Nouvelle commande' })).toBeVisible();

  await page.locator('nav.side').getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page).toHaveURL(/\/login$/);

  // La session est révoquée côté serveur : les pages protégées renvoient à la connexion.
  await page.goto('/orders');
  await expect(page).toHaveURL(/\/login$/);
});

test('mauvais mot de passe', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Nom').fill('Bob Waiter');
  await page.getByLabel('Mot de passe').fill('mauvais');
  await page.getByRole('button', { name: 'Se connecter' }).click();

  await expect(page.getByRole('alert')).toHaveText('Identifiants invalides.');
  await expect(page).toHaveURL(/\/login$/);
});
