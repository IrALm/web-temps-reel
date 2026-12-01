import { expect, freeTable, test } from './support';

test('hors ligne, la commande n’est pas perdue : message clair puis envoi au retour du réseau', async ({ as, api }) => {
  const table = await freeTable(await api('manager'));
  const waiter = await as('waiter');
  await waiter.goto('/orders');

  await waiter.getByLabel('Numéro de table').fill(String(table));
  await waiter.getByRole('button', { name: 'Ajouter Salade César', exact: true }).click();

  await waiter.context().setOffline(true);
  await waiter.getByRole('button', { name: /Envoyer en cuisine/ }).click();
  await expect(waiter.getByText('Serveur injoignable, vérifiez la connexion.')).toBeVisible();
  // Le panier est conservé.
  await expect(waiter.getByLabel('Numéro de table')).toHaveValue(String(table));

  await waiter.context().setOffline(false);
  await waiter.getByRole('button', { name: /Envoyer en cuisine/ }).click();
  await expect(waiter.getByText(`Commande envoyée en cuisine pour la table ${table}.`)).toBeVisible();
});

test.describe('les cinq modes temps réel livrent la même commande', () => {
  for (const [mode, label] of [
    ['polling', 'Polling'],
    ['long-polling', 'Long polling'],
    ['sse', 'SSE'],
    ['websocket', 'WebSocket'],
    ['socketio', 'Socket.IO'],
  ] as const) {
    test(label, async ({ as, api }) => {
      const cook = await as('cook');
      await cook.addInitScript((m) => localStorage.setItem('resto-commande:mode', m), mode);
      await cook.goto('/orders');
      await expect(cook.getByRole('heading', { name: 'À préparer' })).toBeVisible();

      const table = await freeTable(await api('manager'));
      const created = await (await api('waiter')).post('/api/orders', {
        data: { tableNumber: table, items: [{ menuItemId: 'seed-burger', quantity: 1 }] },
      });
      expect(created.status()).toBe(201);

      await expect(
        cook.locator('section[data-s="pending"]').getByRole('article', { name: `Table ${table}` }),
      ).toBeVisible();
    });
  }
});
