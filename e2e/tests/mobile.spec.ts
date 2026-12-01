import {authFile, expect, freeTable, test} from './support';

/**
 * Le serveur prend les commandes sur son téléphone : ce fichier tourne dans le
 * projet « mobile » (Pixel 7, écran tactile), voir playwright.config.ts.
 */
test.use({storageState: authFile('waiter')});

test('prise de commande et suivi sur téléphone, avec la barre d’onglets', async ({page, api}) => {
  const table = await freeTable(await api('manager'));
  await page.goto('/orders');

  // Navigation mobile : barre d'onglets en bas, pas de menu latéral.
  await expect(page.locator('nav.tabbar')).toBeVisible();
  await expect(page.locator('nav.side')).toBeHidden();

  const orderTab = page.getByRole('tab', {name: 'Nouvelle commande'});
  const trackTab = page.getByRole('tab', {name: /Suivi/});
  await expect(orderTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', {name: 'Mes commandes'})).toBeHidden();

  await page.getByLabel('Numéro de table').fill(String(table));
  await page.getByRole('button', {name: 'Ajouter Salade César', exact: true}).tap();
  await page.getByRole('button', {name: /Envoyer en cuisine/}).tap();
  await expect(page.getByText(`Commande envoyée en cuisine pour la table ${table}.`)).toBeVisible();

  await trackTab.tap();
  await expect(trackTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', {name: 'Nouvelle commande'})).toBeHidden();
  await expect(page.locator('article.tcard', {hasText: `Table ${table}`})).toBeVisible();

  await page.locator('nav.tabbar a[data-c="chat"]').tap();
  await expect(page).toHaveURL(/\/chat$/);
});
