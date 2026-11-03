import {HttpErrorResponse} from '@angular/common/http';

/** Noms des champs tels que l'utilisateur les voit dans le formulaire. */
const FIELD_LABELS: Record<string, string> = {
  tableNumber: 'Numéro de table',
  items: 'Plats',
  quantity: 'Quantité',
  constraints: 'Précision',
  menuItemId: 'Plat',
  content: 'Message',
};

type ZodIssue = {
  code?: string;
  path?: (string | number)[];
  origin?: string;
  minimum?: number;
  maximum?: number;
};

/** Traduit une issue de validation Zod (renvoyée en 400 par le serveur) en phrase lisible. */
function describeIssue(issue: ZodIssue): string {
  const field = [...(issue.path ?? [])].reverse().find((p) => typeof p === 'string');
  const label = (field && FIELD_LABELS[field]) ?? 'Champ';
  const unit = issue.origin === 'string' ? ' caractères' : issue.origin === 'array' ? ' éléments' : '';
  switch (issue.code) {
    case 'too_big':
      return `${label} : ${issue.maximum}${unit} maximum.`;
    case 'too_small':
      return `${label} : ${issue.minimum}${unit} minimum.`;
    default:
      return `${label} : valeur invalide.`;
  }
}

/** Message à afficher à l'utilisateur pour une erreur HTTP de l'API. */
export function describeHttpError(error: unknown): string {
  if (!(error instanceof HttpErrorResponse)) {
    return 'Une erreur inattendue est survenue.';
  }
  if (error.status === 0) {
    return 'Serveur injoignable, vérifiez la connexion.';
  }
  if (error.status === 403) {
    return "Votre rôle ne permet pas d'effectuer cette action.";
  }
  const body = error.error as {message?: unknown; errors?: ZodIssue[]} | null;
  if (error.status === 400 && Array.isArray(body?.errors) && body.errors.length) {
    return body.errors.map(describeIssue).join(' ');
  }
  if (typeof body?.message === 'string') {
    return body.message;
  }
  return 'Action refusée par le serveur.';
}
