import { expect, freeTable, test } from './support';

/**
 * Parcours principal, sur deux navigateurs à la fois : le serveur commande,
 * la cuisine voit la commande arriver sans recharger, la prépare, et le
 * serveur est prévenu puis la sert. Tout passe par le vrai proxy, le vrai
 * backend et le WebSocket (mode temps réel par défaut).
 */
test('du serveur à la cuisine et retour, en temps réel', async ({ as, api }) => {
  const table = await freeTable(await api('manager'));
  const waiter = await as('waiter');
  const cook = await as('cook');

  await cook.goto('/orders');
  const kitchen = (status: string) =>
    cook.locator(`section[data-s="${status}"]`).getByRole('article', { name: `Table ${table}` });
  await expect(cook.getByRole('heading', { name: 'À préparer' })).toBeVisible();

  // Prise de commande.
  await waiter.goto('/orders');
  await waiter.getByLabel('Numéro de table').fill(String(table));
  await waiter.getByRole('button', { name: 'Ajouter Burger végétarien', exact: true }).click();
  await waiter.getByRole('button', { name: 'Ajouter un Burger végétarien', exact: true }).click();
  await waiter.getByRole('button', { name: /Envoyer en cuisine/ }).click();
  await expect(waiter.getByText(`Commande envoyée en cuisine pour la table ${table}.`)).toBeVisible();

  // La cuisine la reçoit en direct.
  await expect(kitchen('pending')).toBeVisible();
  await expect(kitchen('pending')).toContainText('2×');
  await expect(kitchen('pending')).toContainText('Burger végétarien');

  await kitchen('pending').getByRole('button', { name: 'Commencer' }).click();
  await kitchen('in_preparation').getByRole('button', { name: 'Prête, appeler la salle' }).click();
  await expect(kitchen('ready')).toBeVisible();

  // Le serveur est prévenu et sert.
  await expect(waiter.getByText(`Table ${table} prête au passe`)).toBeVisible();
  const card = waiter.locator('article.tcard', { hasText: `Table ${table}` });
  await card.getByRole('button', { name: 'Marquer servie' }).click();
  await expect(card.getByRole('button', { name: /Annuler, pas encore servie/ })).toBeVisible();

  // La cuisine la voit passer dans « Servies récemment ».
  await expect(kitchen('served')).toBeVisible();
});

test('la cuisine annonce les commandes déjà en attente au chargement', async ({ as, api }) => {
  const table = await freeTable(await api('manager'));
  const waiterApi = await api('waiter');
  const created = await waiterApi.post('/api/orders', {
    data: { tableNumber: table, items: [{ menuItemId: 'seed-salad', quantity: 1, constraints: ['sans croûtons'] }] },
  });
  expect(created.status()).toBe(201);

  const cook = await as('cook');
  await cook.goto('/orders');

  const ticket = cook.locator('section[data-s="pending"]').getByRole('article', { name: `Table ${table}` });
  await expect(ticket).toContainText('Salade César');
  await expect(ticket).toContainText('sans croûtons');
});

test("une annulation du responsable disparaît de l'écran cuisine en direct", async ({ as, api }) => {
  const table = await freeTable(await api('manager'));
  const order = await (
    await (await api('waiter')).post('/api/orders', {
      data: { tableNumber: table, items: [{ menuItemId: 'seed-burger', quantity: 1 }] },
    })
  ).json();

  const cook = await as('cook');
  await cook.goto('/orders');
  const ticket = cook.locator('section[data-s="pending"]').getByRole('article', { name: `Table ${table}` });
  await expect(ticket).toBeVisible();

  // Le responsable annule pendant que la cuisine regarde encore la commande « À préparer ».
  const cancel = await (await api('manager')).patch(`/api/orders/${order.id}/status`, {
    data: { expectedStatus: 'pending', requestedStatus: 'cancelled' },
  });
  expect(cancel.ok()).toBe(true);

  // L'écran cuisine se met à jour tout seul : la commande disparaît des colonnes.
  await expect(ticket).toHaveCount(0);
});
