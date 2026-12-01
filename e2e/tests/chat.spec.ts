import {expect, test} from './support';

test('un message du serveur arrive en direct chez la cuisine', async ({as}) => {
  const content = `Allergie aux noix, table 12 (${Date.now()})`;
  const waiter = await as('waiter');
  const cook = await as('cook');

  await cook.goto('/chat');
  await cook
    .getByRole('button', {name: /Général/})
    .first()
    .click();
  await waiter.goto('/chat');
  await waiter
    .getByRole('button', {name: /Général/})
    .first()
    .click();

  await waiter.getByRole('textbox', {name: 'Message'}).fill(content);
  await waiter.getByRole('button', {name: 'Envoyer'}).click();

  await expect(waiter.getByRole('log', {name: 'Messages'})).toContainText(content);
  await expect(cook.getByRole('log', {name: 'Messages'})).toContainText(content);
});

test("un message reçu ailleurs que dans la conversation ouverte s'affiche en non lu", async ({as}) => {
  const waiter = await as('waiter');
  const manager = await as('manager');

  // Le responsable est sur les commandes : son onglet Chat doit signaler le nouveau message.
  // Point de départ : les non-lus annoncés par le serveur au chargement (d'autres
  // tests écrivent en parallèle dans le canal Général, d'où « augmente » et non « +1 »).
  const summary = manager.waitForResponse((r) => r.url().endsWith('/api/chat/summary'));
  await manager.goto('/orders');
  const before = ((await (await summary).json()) as {unread: number}[]).reduce((n, s) => n + s.unread, 0);
  const badge = manager.locator('nav.side a[data-c="chat"] .nav-badge');
  const shown = async () => Number((await badge.count()) ? await badge.textContent() : 0);
  await expect.poll(shown).toBe(before);

  await waiter.goto('/chat');
  await waiter
    .getByRole('button', {name: /Général/})
    .first()
    .click();
  await waiter.getByRole('textbox', {name: 'Message'}).fill(`Rupture de frites (${Date.now()})`);
  await waiter.getByRole('button', {name: 'Envoyer'}).click();

  await expect.poll(shown).toBeGreaterThan(before);
});
