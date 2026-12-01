import {Component, inject, signal} from '@angular/core';
import {RouterLink} from '@angular/router';
import {AuthService} from '../../core/services/auth.service';
import {ThemeService} from '../../core/services/theme.service';
import {InstallPromptComponent} from '../../shared/install-prompt/install-prompt.component';

/** Page d'accueil publique de KitchUp : présentation, démo, installation. */
@Component({
  selector: 'app-landing',
  imports: [RouterLink, InstallPromptComponent],
  templateUrl: './landing.component.html',
  styleUrl: './landing.component.css',
})
export class LandingComponent {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  protected readonly year = new Date().getFullYear();
  /** Le lecteur YouTube n'est chargé qu'au clic sur la miniature. */
  protected readonly videoPlaying = signal(false);

  protected readonly steps = [
    {
      title: 'Commande',
      text: 'Le serveur prend la commande sur son téléphone, précisions comprises (« sans oignon », « bien cuit »).',
    },
    {
      title: 'En préparation',
      text: "Le ticket arrive sur l'écran de son poste en cuisine, annoncé à voix haute si l'équipe le souhaite.",
    },
    {title: 'Prête au passe', text: 'La cuisine appuie sur « Prête » : le téléphone du serveur bipe et vibre.'},
    {title: 'Servie', text: 'Le serveur confirme depuis la table. La salle et la cuisine le voient aussitôt.'},
  ];
}
