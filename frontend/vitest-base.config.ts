import {defineConfig} from 'vitest/config';

/**
 * Configuration complémentaire du runner de tests Angular (voir angular.json,
 * option runnerConfig).
 *
 * Isolation entre fichiers de test : le runner Angular la désactive par défaut.
 * Sans elle, les fichiers qui tournent dans le même worker partagent leurs
 * modules, et une doublure vi.mock (socket.io-client) n'est plus appliquée si
 * un autre fichier a chargé le vrai module avant : le résultat dépend alors de
 * l'ordre d'exécution et diffère d'une machine à l'autre.
 */
export default defineConfig({
  test: {
    isolate: true,
  },
});
