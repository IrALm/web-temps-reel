import {Injectable, UnauthorizedException} from '@nestjs/common';
import bcrypt from 'bcryptjs';
import type {UserRole} from '@resto/shared';
import {PrismaService} from '../prisma/prisma.service.js';

export type AuthenticatedUser = {
  id: string;
  name: string;
  role: UserRole;
};

/**
 * Hash comparé quand le nom n'existe pas : la réponse prend alors le même
 * temps qu'un mauvais mot de passe, ce qui empêche de deviner les noms de
 * comptes existants en mesurant la durée de la requête.
 */
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  async validateCredentials(
    name: string,
    password: string,
  ): Promise<AuthenticatedUser> {
    const user = await this.prisma.user.findFirst({where: {name}});
    const isValid = await bcrypt.compare(password, user?.password ?? DUMMY_HASH);

    if (!user || !isValid) {
      throw new UnauthorizedException('Identifiants invalides');
    }

    return {id: user.id, name: user.name, role: user.role};
  }

  /**
   * Utilisé pour l'authentification au handshake Socket.IO : le client
   * fournit un identifiant utilisateur, le serveur va chercher son rôle
   * réel en base plutôt que de faire confiance à ce que le client prétend.
   * `null` si l'identifiant ne correspond à aucun compte.
   */
  async findById(id: string): Promise<AuthenticatedUser | null> {
    const user = await this.prisma.user.findUnique({where: {id}});
    return user ? {id: user.id, name: user.name, role: user.role} : null;
  }

  /** Annuaire minimal utilisé par le frontend pour afficher les noms des auteurs dans le chat. */
  listUsers(): Promise<AuthenticatedUser[]> {
    return this.prisma.user.findMany({
      select: {id: true, name: true, role: true},
      orderBy: {name: 'asc'},
    });
  }
}
