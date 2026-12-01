import { mkdirSync, writeFileSync } from 'node:fs';
import { request, type FullConfig } from '@playwright/test';
import { PASSWORD, ROLES, SESSION_STORAGE_KEY, authFile } from './tests/support';

/** Attend que la stack réponde (migrations et seed passés). */
async function waitForStack(baseURL: string): Promise<void> {
  const api = await request.newContext({ baseURL });
  const deadline = Date.now() + 120_000;
  try {
    while (Date.now() < deadline) {
      const res = await api.get('/api/restaurant').catch(() => null);
      if (res?.ok()) return;
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error(`La stack ne répond pas sur ${baseURL} : lancer « npm run stack:up » dans e2e/.`);
  } finally {
    await api.dispose();
  }
}

/**
 * Une connexion par rôle, une seule fois pour toute la suite : la connexion
 * est limitée à 5 tentatives par minute et par IP (3 ici, 2 dans login.spec).
 * L'état sauvegardé contient les cookies de session et l'utilisateur gardé
 * dans le localStorage pour l'affichage (le guard Angular le lit).
 */
export default async function globalSetup(config: FullConfig): Promise<void> {
  const baseURL = config.projects[0].use.baseURL!;
  await waitForStack(baseURL);
  mkdirSync(authFile('manager').replace(/[^/\\]+$/, ''), { recursive: true });

  for (const [role, name] of Object.entries(ROLES)) {
    const api = await request.newContext({ baseURL });
    const res = await api.post('/api/auth/login', { data: { name, password: PASSWORD } });
    if (!res.ok()) {
      throw new Error(`Connexion de ${name} impossible (${res.status()}) : attendre une minute si 429.`);
    }
    const user = await res.json();
    const state = await api.storageState();
    state.origins = [
      { origin: new URL(baseURL).origin, localStorage: [{ name: SESSION_STORAGE_KEY, value: JSON.stringify(user) }] },
    ];
    writeFileSync(authFile(role as keyof typeof ROLES), JSON.stringify(state, null, 2));
    await api.dispose();
  }
}
