import { expect, resetTable, test } from './support';

/** Table 3 du seed : salle du rez-de-chaussée, 6 places. Réservée à ce fichier. */
const TABLE = 3;

// Deux scènes WebGL (rendu logiciel en headless) : plus lent qu'un écran classique.
test.describe.configure({ mode: 'serial', timeout: 60_000 });

test.beforeEach(async ({ api }) => {
  await resetTable(await api('manager'), TABLE);
});

test('la salle 3D se synchronise et le panneau de table pilote le service', async ({ as }) => {
  const manager = await as('manager');
  const watcher = await as('waiter');
  await watcher.goto('/salle');
  await manager.goto('/salle');

  await expect(manager.locator('canvas.floor-canvas')).toBeVisible();
  await expect(manager.getByRole('status').filter({ hasText: 'Synchronisé' })).toBeVisible();

  const label = (page: typeof manager) =>
    page.locator('.table-label').filter({ has: page.locator('.tl-num', { hasText: new RegExp(`^${TABLE}$`) }) });

  await label(manager).click();
  const panel = manager.getByRole('dialog', { name: `Table ${TABLE}` });
  await expect(panel.locator('.status')).toHaveText('Libre');

  await panel.getByRole('button', { name: /^Installer 2 personnes$/ }).click();
  await expect(panel.locator('.status')).toHaveText('Occupée');
  await expect(panel.getByRole('status')).toHaveText(`2 personnes installées à la table ${TABLE}.`);

  // L'autre écran voit la table changer d'état sans recharger.
  await expect(label(watcher)).toHaveAttribute('data-status', 'occupied');

  await panel.getByRole('button', { name: 'Libérer la table' }).click();
  await manager.getByRole('alertdialog').getByRole('button', { name: 'Libérer la table' }).click();
  await expect(panel.locator('.status')).toHaveText('Libre');
  await expect(label(watcher)).toHaveAttribute('data-status', 'free');
});

test('la table ne peut pas être libérée tant qu’une commande est en cours', async ({ as, api }) => {
  const waiterApi = await api('waiter');
  await waiterApi.post(`/api/tables/${TABLE}/seat`, { data: { guests: 2, expectedStatus: 'free' } });
  await waiterApi.post('/api/orders', { data: { tableNumber: TABLE, items: [{ menuItemId: 'seed-burger', quantity: 1 }] } });

  const manager = await as('manager');
  await manager.goto('/salle');
  await manager.locator('.table-label').filter({ has: manager.locator('.tl-num', { hasText: new RegExp(`^${TABLE}$`) }) }).click();
  const panel = manager.getByRole('dialog', { name: `Table ${TABLE}` });
  await expect(panel).toContainText('quand sa commande sera servie ou annulée');

  await panel.getByRole('button', { name: 'Libérer la table' }).click();
  await manager.getByRole('alertdialog').getByRole('button', { name: 'Libérer la table' }).click();

  await expect(panel.getByRole('status')).toHaveText(
    `Impossible de libérer la table ${TABLE} : 1 commande est encore en cours.`,
  );
  await expect(panel.locator('.status')).toHaveText('Occupée');
});
