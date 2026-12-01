import { expect, test } from './support';

test.describe('sans session', () => {
  test('les écrans de service renvoient à la connexion', async ({ page }) => {
    for (const path of ['/orders', '/salle', '/chat', '/tableau-de-bord', '/reglages']) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/login$/);
    }
  });

  test("la page d'accueil est servie avec les en-têtes de sécurité du proxy", async ({ page }) => {
    const response = await page.goto('/');

    await expect(page).toHaveTitle('KitchUp · La cuisine connectée');
    const headers = response!.headers();
    expect(headers['content-security-policy']).toContain("default-src 'self'");
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['server']).toBe('nginx');
  });

  test("une URL directe d'écran est servie par le fallback de l'application (pas de 404 nginx)", async ({ page }) => {
    const response = await page.goto('/login');
    expect(response!.status()).toBe(200);
  });
});

test.describe('par rôle', () => {
  test('le responsable voit le tableau de bord et les réglages', async ({ as }) => {
    const page = await as('manager');
    await page.goto('/orders');

    const nav = page.locator('nav.side');
    await expect(nav.getByRole('link', { name: /Tableau de bord/ })).toBeVisible();
    await expect(nav.getByRole('link', { name: /Réglages/ })).toBeVisible();
  });

  test('la cuisine et le serveur ne les voient pas', async ({ as }) => {
    for (const role of ['cook', 'waiter'] as const) {
      const page = await as(role);
      await page.goto('/orders');
      const nav = page.locator('nav.side');
      await expect(nav.locator('a[data-c="orders"]')).toBeVisible();
      await expect(nav.getByRole('link', { name: /Tableau de bord/ })).toHaveCount(0);
      await expect(nav.getByRole('link', { name: /Réglages/ })).toHaveCount(0);
    }
  });

  test('chaque rôle arrive sur son écran', async ({ as }) => {
    const cook = await as('cook');
    await cook.goto('/orders');
    await expect(cook.getByRole('heading', { name: 'Prêtes au passe' })).toBeVisible();

    const waiter = await as('waiter');
    await waiter.goto('/orders');
    await expect(waiter.getByRole('heading', { name: 'Mes commandes' })).toBeVisible();
  });

  test('une URL inconnue ramène aux commandes', async ({ as }) => {
    const page = await as('waiter');
    await page.goto('/nimporte-quoi');
    await expect(page).toHaveURL(/\/orders$/);
  });
});

test.describe('session', () => {
  test("un token d'accès expiré est renouvelé sans repasser par la connexion", async ({ as }) => {
    const page = await as('cook');
    // Simule l'expiration (15 min) : le cookie d'accès disparaît, le refresh token reste.
    await page.context().clearCookies({ name: 'resto_session' });

    await page.goto('/orders');

    await expect(page).toHaveURL(/\/orders$/);
    await expect(page.getByRole('heading', { name: 'À préparer' })).toBeVisible();
    const cookies = await page.context().cookies();
    expect(cookies.some((c) => c.name === 'resto_session')).toBe(true);
  });
});
