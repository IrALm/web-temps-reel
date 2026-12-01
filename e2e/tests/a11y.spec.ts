import AxeBuilder from '@axe-core/playwright';
import {type Role, expect, test} from './support';

// L'analyse axe d'un écran est plus lente quand la liste des commandes est longue.
test.describe.configure({timeout: 60_000});

const KNOWN: Record<string, string[]> = {
  accueil: ['color-contrast', 'label-content-name-mismatch'],
  connexion: ['color-contrast'],
  serveur: ['label-content-name-mismatch'],
  cuisine: ['label-content-name-mismatch', 'scrollable-region-focusable'],
  responsable: ['aria-allowed-attr', 'color-contrast', 'label-content-name-mismatch'],
  chat: ['label-content-name-mismatch', 'scrollable-region-focusable'],
  salle: ['label-content-name-mismatch'],
  'tableau de bord': ['label-content-name-mismatch', 'nested-interactive'],
  réglages: ['label-content-name-mismatch'],
};

const SCREENS: [string, Role | null, string][] = [
  ['accueil', null, '/'],
  ['connexion', null, '/login'],
  ['serveur', 'waiter', '/orders'],
  ['cuisine', 'cook', '/orders'],
  ['responsable', 'manager', '/orders'],
  ['chat', 'waiter', '/chat'],
  ['salle', 'manager', '/salle'],
  ['tableau de bord', 'manager', '/tableau-de-bord'],
  ['réglages', 'manager', '/reglages'],
];

for (const [name, role, path] of SCREENS) {
  test(`accessibilité · ${name}`, async ({as, browser}) => {
    const page = role ? await as(role) : await (await browser.newContext()).newPage();
    await page.goto(path);
    // Laisse arriver les données (listes, graphiques) avant l'analyse.
    await page.waitForLoadState('networkidle').catch(() => {});

    const {violations} = await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();

    const found = violations.map((v) => v.id).sort();
    const unexpected = violations
      .filter((v) => !KNOWN[name].includes(v.id))
      .map((v) => `${v.impact} · ${v.id} · ${v.help} · ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    expect(unexpected, `nouvelles violations sur l'écran « ${name} » (règles trouvées : ${found.join(', ')})`).toEqual(
      [],
    );
  });
}
