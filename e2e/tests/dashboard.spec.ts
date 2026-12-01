import {expect, test} from './support';

test.describe('tableau de bord du responsable', () => {
  test('raconte le service, change de période et filtre par catégorie', async ({as}) => {
    const page = await as('manager');
    await page.goto('/tableau-de-bord');

    const hero = page.locator('.hero-text');
    await expect(hero).toHaveText(/^Aujourd'hui, /);
    await expect(page.locator('.kpi', {hasText: "Chiffre d'affaires"})).toBeVisible();
    await expect(page.getByRole('status').filter({hasText: 'En direct via'})).toContainText('WebSocket');

    await page.getByRole('group', {name: 'Période analysée'}).getByRole('button', {name: '7 jours'}).click();
    await expect(hero).toHaveText(/^Sur les 7 derniers jours, /);
    // L'historique de démo remplit les graphiques sur 7 jours.
    await expect(page.locator('app-heatmap [role="table"]')).toBeVisible();

    const legend = page.locator('app-donut-chart .legend button').first();
    await legend.click();
    await expect(legend).toHaveAttribute('aria-pressed', 'true');
  });

  test('est réservé au responsable', async ({as}) => {
    const page = await as('waiter');
    await page.goto('/tableau-de-bord');
    await expect(page).toHaveURL(/\/orders$/);
  });
});
