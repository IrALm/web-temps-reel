// Ajoute au résumé du job GitHub Actions un tableau de couverture lisible
// (carreaux de couleur selon le taux), à partir d'un coverage-summary.json
// produit par Vitest (reporter « json-summary »).
//   node .github/scripts/coverage-summary.mjs "<titre>" <chemin/vers/coverage-summary.json>
import {appendFileSync, existsSync, readFileSync} from 'node:fs';

const [title, file] = process.argv.slice(2);
const out = process.env.GITHUB_STEP_SUMMARY;

if (!out) process.exit(0);
if (!file || !existsSync(file)) {
  appendFileSync(out, `### ${title}\n\n⬜ Pas de rapport de couverture.\n\n`);
  process.exit(0);
}

const {total} = JSON.parse(readFileSync(file, 'utf8'));
const tile = (pct) => (pct >= 90 ? '🟩' : pct >= 75 ? '🟨' : '🟥');
const row = (label, key) => `| ${tile(total[key].pct)} ${label} | **${total[key].pct.toFixed(1).replace('.', ',')} %** | ${total[key].covered} / ${total[key].total} |`;

appendFileSync(
  out,
  [
    `### ${title}`,
    '',
    '| Mesure | Couverture | Couvert |',
    '|---|---:|---:|',
    row('Lignes', 'lines'),
    row('Instructions', 'statements'),
    row('Fonctions', 'functions'),
    row('Branches', 'branches'),
    '',
    '',
  ].join('\n'),
);
