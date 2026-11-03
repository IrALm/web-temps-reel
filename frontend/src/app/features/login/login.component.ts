import {HttpErrorResponse} from '@angular/common/http';
import {Component, inject, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {Router, RouterLink} from '@angular/router';
import {AuthService} from '../../core/services/auth.service';
import {RestaurantService} from '../../core/services/restaurant.service';
import {InstallPromptComponent} from '../../shared/install-prompt/install-prompt.component';

@Component({
  selector: 'app-login',
  imports: [FormsModule, RouterLink, InstallPromptComponent],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css',
})
export class LoginComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly restaurant = inject(RestaurantService);

  constructor() {
    void this.restaurant.load().catch(() => {});
  }

  protected name = '';
  protected password = '';
  protected readonly error = signal<string | null>(null);
  protected readonly loading = signal(false);

  protected get roleHint(): string | null {
    const n = this.name.toLowerCase();
    if (n.includes('manager')) return 'Responsable';
    if (n.includes('waiter')) return 'Serveur';
    if (n.includes('cook')) return 'Cuisine';
    return null;
  }

  protected async submit(): Promise<void> {
    if (!this.name.trim() || !this.password.trim()) {
      this.error.set('Nom et mot de passe requis.');
      return;
    }

    this.error.set(null);
    this.loading.set(true);
    try {
      await this.auth.login(this.name, this.password);
      await this.router.navigateByUrl('/orders');
    } catch (error) {
      this.error.set(
        error instanceof HttpErrorResponse && error.status === 429
          ? 'Trop de tentatives, réessayez dans une minute.'
          : 'Identifiants invalides.',
      );
    } finally {
      this.loading.set(false);
    }
  }
}
