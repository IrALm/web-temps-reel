import {Component, computed, inject, input} from '@angular/core';
import {Router, RouterLink, RouterLinkActive} from '@angular/router';
import {AuthService} from '../../core/services/auth.service';
import {type ThemeMode, ThemeService} from '../../core/services/theme.service';

export const ROLE_LABELS: Record<string, string> = {
  manager: 'Responsable',
  waiter: 'Serveur',
  cook: 'Cuisine',
};

/**
 * Cadre commun des écrans connectés : barre latérale sur grand écran,
 * barre d'onglets en bas sur mobile (comme une application native).
 * Les actions propres à la page se placent avec l'attribut `shell-actions`.
 */
@Component({
  selector: 'app-shell',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './app-shell.component.html',
  styleUrl: './app-shell.component.css',
})
export class AppShellComponent {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  private readonly router = inject(Router);

  /** Titre affiché dans l'en-tête de la page. */
  readonly title = input.required<string>();
  /** Contenu pleine largeur, sans marge (scène 3D, chat). */
  readonly flush = input(false);

  protected readonly roleLabel = computed(() => ROLE_LABELS[this.auth.user()?.role ?? ''] ?? '');
  protected readonly ordersLabel = computed(() =>
    this.auth.user()?.role === 'cook' ? 'Cuisine' : 'Commandes',
  );
  protected readonly initials = computed(() =>
    (this.auth.user()?.name ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join(''),
  );
  protected readonly themeModes: {value: ThemeMode; label: string}[] = [
    {value: 'system', label: 'Système'},
    {value: 'light', label: 'Clair'},
    {value: 'dark', label: 'Sombre'},
  ];

  protected logout(): void {
    void this.auth.logout();
    void this.router.navigateByUrl('/login');
  }
}
