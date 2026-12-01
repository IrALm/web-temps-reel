import {HttpErrorResponse} from '@angular/common/http';
import {describeHttpError} from './http-error';

const httpError = (status: number, error: unknown = null) => new HttpErrorResponse({status, error});

describe('describeHttpError', () => {
  it('reste générique pour une erreur qui ne vient pas de HttpClient', () => {
    expect(describeHttpError(new Error('boom'))).toBe('Une erreur inattendue est survenue.');
    expect(describeHttpError(undefined)).toBe('Une erreur inattendue est survenue.');
  });

  it('signale un serveur injoignable (status 0)', () => {
    expect(describeHttpError(httpError(0))).toBe('Serveur injoignable, vérifiez la connexion.');
  });

  it('explique un refus lié au rôle (403)', () => {
    expect(describeHttpError(httpError(403, {message: 'Forbidden'}))).toBe(
      "Votre rôle ne permet pas d'effectuer cette action.",
    );
  });

  it('traduit les erreurs de validation Zod avec le nom du champ visible', () => {
    const error = httpError(400, {
      errors: [
        {code: 'too_big', path: ['items', 0, 'quantity'], origin: 'number', maximum: 99},
        {code: 'too_small', path: ['items'], origin: 'array', minimum: 1},
        {code: 'too_big', path: ['items', 0, 'constraints', 0], origin: 'string', maximum: 200},
      ],
    });

    expect(describeHttpError(error)).toBe(
      'Quantité : 99 maximum. Plats : 1 éléments minimum. Précision : 200 caractères maximum.',
    );
  });

  it('retombe sur « Champ » et « valeur invalide » pour un cas inconnu', () => {
    const error = httpError(400, {errors: [{code: 'invalid_type', path: ['inconnu']}]});

    expect(describeHttpError(error)).toBe('Champ : valeur invalide.');
  });

  it('reprend le message du serveur (409, 422…)', () => {
    expect(describeHttpError(httpError(409, {message: 'La commande de la table 7 a changé.'}))).toBe(
      'La commande de la table 7 a changé.',
    );
  });

  it('a un message par défaut si le serveur ne donne aucun détail', () => {
    expect(describeHttpError(httpError(500))).toBe('Action refusée par le serveur.');
    expect(describeHttpError(httpError(400, {errors: []}))).toBe('Action refusée par le serveur.');
  });
});
