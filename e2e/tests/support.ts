import { join } from 'node:path';
import { type APIRequestContext, type Page, test as base, expect } from '@playwright/test';

/** Comptes du seed (prisma/seed.js). */
export const ROLES = { manager: 'Alice Manager', waiter: 'Bob Waiter', cook: 'Chloe Cook' } as const;
export type Role = keyof typeof ROLES;
export const PASSWORD = 'password123';
/** Clé du localStorage où le frontend garde l'utilisateur pour l'affichage (AuthService). */
export const SESSION_STORAGE_KEY = 'resto-commande:session';

export const authFile = (role: Role) => join(__dirname, '..', '.auth', `${role}.json`);

/**
 * Numéro de table propre à un test : les commandes ne sont pas liées au plan
 * de salle (1 à 34). On tire un numéro à 3 chiffres qu'aucune commande du
 * service en cours n'utilise, pour qu'aucun ticket d'un autre test (ou d'un
 * lancement précédent sur la même stack) ne porte le même numéro.
 */
export async function freeTable(api: APIRequestContext): Promise<number> {
  const orders: { tableNumber: number }[] = await (await api.get('/api/orders')).json();
  const used = new Set(orders.map((o) => o.tableNumber));
  for (let attempt = 0; attempt < 200; attempt++) {
    const table = 100 + Math.floor(Math.random() * 900);
    if (!used.has(table)) return table;
  }
  throw new Error('Plus de numéro de table libre : relancer la stack (npm run stack:down puis stack:up).');
}

/**
 * Relève ce qui ne doit jamais arriver dans un navigateur : exception non
 * rattrapée, ou ressource bloquée par la CSP du proxy (script, style,
 * connexion WebSocket…). Les échecs réseau ordinaires ne comptent pas.
 */
function watch(page: Page, problems: string[]): void {
  page.on('pageerror', (error) => problems.push(`Exception : ${error.message}`));
  page.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error' && /Content Security Policy|Refused to (load|connect|execute|apply)/i.test(text)) {
      problems.push(`CSP : ${text}`);
    }
  });
}

type Fixtures = {
  /** Ouvre une page dans un navigateur connecté avec ce rôle (plusieurs rôles possibles dans un même test). */
  as: (role: Role) => Promise<Page>;
  /** Client API connecté avec ce rôle (préparation des données). */
  api: (role: Role) => Promise<APIRequestContext>;
};

export const test = base.extend<Fixtures>({
  page: async ({ page }, use) => {
    const problems: string[] = [];
    watch(page, problems);
    await use(page);
    expect(problems, 'erreurs dans le navigateur').toEqual([]);
  },

  as: async ({ browser }, use) => {
    const problems: string[] = [];
    const contexts: Awaited<ReturnType<typeof browser.newContext>>[] = [];
    await use(async (role) => {
      const context = await browser.newContext({ storageState: authFile(role) });
      contexts.push(context);
      const page = await context.newPage();
      watch(page, problems);
      return page;
    });
    await Promise.all(contexts.map((c) => c.close()));
    expect(problems, 'erreurs dans le navigateur').toEqual([]);
  },

  api: async ({ playwright, baseURL }, use) => {
    const clients: APIRequestContext[] = [];
    await use(async (role) => {
      const client = await playwright.request.newContext({ baseURL, storageState: authFile(role) });
      clients.push(client);
      return client;
    });
    await Promise.all(clients.map((c) => c.dispose()));
  },
});

export { expect };

/** Remet une table du plan à « libre » : annule ses commandes en cours, la libère ou annule la réservation. */
export async function resetTable(api: APIRequestContext, number: number): Promise<void> {
  const tables: { number: number; status: string }[] = await (await api.get('/api/tables')).json();
  const table = tables.find((t) => t.number === number);
  if (!table) throw new Error(`Table ${number} absente du plan`);
  if (table.status === 'reserved') {
    expect((await api.post(`/api/tables/${number}/cancel-reservation`)).ok()).toBe(true);
  }
  if (table.status === 'occupied') {
    const orders: { id: string; tableNumber: number; status: string }[] = await (await api.get('/api/orders')).json();
    for (const o of orders.filter((o) => o.tableNumber === number && ['pending', 'in_preparation', 'ready'].includes(o.status))) {
      await api.patch(`/api/orders/${o.id}/status`, { data: { expectedStatus: o.status, requestedStatus: 'cancelled' } });
    }
    expect((await api.post(`/api/tables/${number}/release`)).ok()).toBe(true);
  }
}
