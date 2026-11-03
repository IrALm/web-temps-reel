import {Injectable} from '@nestjs/common';
import type {OrderStatus, UserRole} from '@resto/shared';

/**
 * Règles d'autorisation pour les actions sur une commande — partagées entre
 * `OrdersController` (REST) et `RealtimeGateway` (Socket.IO) pour éviter
 * que les deux transports divergent sur qui a le droit de faire quoi.
 *
 * Répartition du travail :
 * - la cuisine prépare (pending → in_preparation → ready) ;
 * - le serveur sert (ready → served) et peut annuler un « servie » tapé
 *   par erreur (served → ready) ;
 * - le responsable peut tout faire, y compris annuler une commande.
 * La validité de la transition elle-même est vérifiée par OrderService.
 */
@Injectable()
export class OrderAuthorizationService {
  canCreate(role: UserRole): boolean {
    return role === 'waiter' || role === 'manager';
  }

  canUpdateStatus(role: UserRole, requestedStatus: OrderStatus, expectedStatus?: OrderStatus): boolean {
    if (role === 'manager') return true;
    switch (requestedStatus) {
      case 'cancelled':
        return false;
      case 'in_preparation':
        return role === 'cook';
      case 'ready':
        // La cuisine annonce le plat prêt ; le serveur ne fait qu'annuler son « servie ».
        return role === 'cook' ? expectedStatus !== 'served' : role === 'waiter' && expectedStatus === 'served';
      case 'served':
        return role === 'waiter';
      default:
        return false;
    }
  }
}
