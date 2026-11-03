import {HttpClient} from '@angular/common/http';
import {Injectable, PLATFORM_ID, inject, signal} from '@angular/core';
import {isPlatformBrowser} from '@angular/common';
import {Router} from '@angular/router';
import {firstValueFrom} from 'rxjs';
import type {SessionUser} from '@resto/shared';
import {API_BASE_URL} from '../config';

const STORAGE_KEY = 'resto-commande:session';
/** Le token d'accès vit 15 min côté serveur : on le renouvelle avant. */
const PROACTIVE_REFRESH_MS = 10 * 60 * 1000;

/**
 * Les tokens eux-mêmes sont des cookies `httpOnly` posés par le backend : le
 * JavaScript n'y a pas accès et le navigateur les envoie tout seul (REST, SSE,
 * WebSocket, Socket.IO). Le `localStorage` ne garde que le nom et le rôle pour
 * l'affichage — il ne donne aucun droit côté serveur.
 *
 * Renouvellement du token d'accès :
 * - toutes les 10 min tant que l'utilisateur est connecté, pour que les
 *   connexions longues (SSE, WebSocket, Socket.IO) trouvent toujours un
 *   cookie valide quand elles se reconnectent ;
 * - à la demande, quand une requête reçoit un 401 (`refresh()`).
 */
@Injectable({providedIn: 'root'})
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly platformId = inject(PLATFORM_ID);

  private readonly _user = signal<SessionUser | null>(this.readStoredUser());
  readonly user = this._user.asReadonly();

  private sessionCheck: Promise<boolean> | null = null;
  private refreshing: Promise<boolean> | null = null;
  private refreshTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    if (this._user()) {
      this.startRefreshTimer();
    }
  }

  async login(name: string, password: string): Promise<SessionUser> {
    const user = await firstValueFrom(
      this.http.post<SessionUser>(`${API_BASE_URL}/auth/login`, {name, password}),
    );
    this.setUser(user);
    this.sessionCheck = Promise.resolve(true);
    this.startRefreshTimer();
    return user;
  }

  async logout(): Promise<void> {
    this.clear();
    try {
      await firstValueFrom(this.http.post(`${API_BASE_URL}/auth/logout`, {}));
    } catch {
      // Les cookies expireront d'eux-mêmes.
    }
  }

  /**
   * Échange le refresh token contre un nouveau token d'accès. Un seul appel à
   * la fois : les requêtes qui reçoivent un 401 en même temps attendent le
   * même résultat. Renvoie `false` si la session n'est plus valide.
   */
  refresh(): Promise<boolean> {
    this.refreshing ??= firstValueFrom(this.http.post<SessionUser>(`${API_BASE_URL}/auth/refresh`, {}))
      .then((user) => {
        this.setUser(user);
        return true;
      })
      .catch(() => false)
      .finally(() => {
        this.refreshing = null;
      });
    return this.refreshing;
  }

  /**
   * Vérifie une fois par chargement de page que la session est valide
   * (`GET /auth/me`, avec refresh automatique si le token d'accès a expiré).
   */
  checkSession(): Promise<boolean> {
    this.sessionCheck ??= firstValueFrom(this.http.get<SessionUser>(`${API_BASE_URL}/auth/me`))
      .then((user) => {
        this.setUser(user);
        return true;
      })
      .catch(() => {
        this.clear();
        return false;
      });
    return this.sessionCheck;
  }

  /** Session définitivement perdue (refresh refusé) : retour à l'écran de connexion. */
  sessionExpired(): void {
    if (!this._user()) {
      return;
    }
    this.clear();
    void this.router.navigateByUrl('/login');
  }

  /** Pour les transports hors HttpClient (fetch, EventSource, sockets) : tente un refresh, sinon déconnecte. */
  async recoverSession(): Promise<boolean> {
    const ok = await this.refresh();
    if (!ok) {
      this.sessionExpired();
    }
    return ok;
  }

  private startRefreshTimer(): void {
    if (!isPlatformBrowser(this.platformId) || this.refreshTimer) {
      return;
    }
    this.refreshTimer = setInterval(() => void this.recoverSession(), PROACTIVE_REFRESH_MS);
  }

  private setUser(user: SessionUser): void {
    this._user.set(user);
    this.writeStoredUser(user);
  }

  private clear(): void {
    this._user.set(null);
    this.writeStoredUser(null);
    this.sessionCheck = null;
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  private readStoredUser(): SessionUser | null {
    if (!isPlatformBrowser(this.platformId)) {
      return null;
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as SessionUser) : null;
    } catch {
      return null;
    }
  }

  private writeStoredUser(user: SessionUser | null): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    try {
      if (user) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Stockage indisponible (navigation privée…) : l'affichage reste en mémoire.
    }
  }
}
