import {Component, OnInit, computed, inject, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {AuthService} from '../../core/services/auth.service';
import {RestaurantService} from '../../core/services/restaurant.service';
import {AppShellComponent} from '../../shared/app-shell/app-shell.component';
import {describeHttpError} from '../../shared/http-error';

/** Logos proposés aux restaurants (frontend/public/logos/). */
export const PRESET_LOGOS = [
  {file: 'logo-cloche.png', label: 'Cloche'},
  {file: 'logo-toque.png', label: 'Toque'},
  {file: 'logo-couverts.png', label: 'Couverts'},
  {file: 'logo-feuille.png', label: 'Feuille'},
  {file: 'logo-flamme.png', label: 'Flamme'},
  {file: 'logo-tasse.png', label: 'Café'},
  {file: 'logo-vague.png', label: 'Vague'},
  {file: 'logo-pizza.png', label: 'Pizza'},
];
const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_BYTES = 2 * 1024 * 1024;

type StationDraft = {id: string; name: string; warnMinutes: number; lateMinutes: number};

/** Réglages du restaurant (responsable) : identité, postes de cuisine, annonces en salle. */
@Component({
  selector: 'app-settings',
  imports: [FormsModule, AppShellComponent],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.css',
})
export class SettingsComponent implements OnInit {
  protected readonly auth = inject(AuthService);
  protected readonly restaurant = inject(RestaurantService);
  protected readonly presets = PRESET_LOGOS;
  protected readonly delays = [
    {value: 0, label: 'Tout de suite'},
    {value: 30, label: 'Après 30 secondes'},
    {value: 60, label: 'Après 1 minute'},
    {value: 120, label: 'Après 2 minutes'},
    {value: 300, label: 'Après 5 minutes'},
  ];

  protected readonly isManager = computed(() => this.auth.user()?.role === 'manager');
  protected name = '';
  protected readonly logoUrl = signal<string | null>(null);
  protected delay = 60;
  protected stations: StationDraft[] = [];
  protected readonly saving = signal(false);
  protected readonly uploading = signal(false);
  protected readonly message = signal<{kind: 'success' | 'error'; text: string} | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      const c = await this.restaurant.load(true);
      this.name = c.name;
      this.logoUrl.set(c.logoUrl);
      this.delay = c.salleAnnounceDelaySec;
      this.stations = c.stations.map(({id, name, warnMinutes, lateMinutes}) => ({id, name, warnMinutes, lateMinutes}));
    } catch (e) {
      this.message.set({kind: 'error', text: describeHttpError(e)});
    }
  }

  protected pickPreset(file: string): void {
    this.logoUrl.set(`/logos/${file}`);
  }

  protected async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!ACCEPTED.includes(file.type)) {
      this.message.set({kind: 'error', text: 'Format non pris en charge : choisissez une image PNG, JPEG ou WebP.'});
      return;
    }
    if (file.size > MAX_BYTES) {
      this.message.set({kind: 'error', text: 'Image trop lourde : 2 Mo maximum.'});
      return;
    }
    this.uploading.set(true);
    try {
      this.logoUrl.set(await this.restaurant.uploadLogo(file));
      this.message.set({kind: 'success', text: 'Logo téléversé. Enregistrez pour l’appliquer.'});
    } catch (e) {
      this.message.set({kind: 'error', text: describeHttpError(e)});
    } finally {
      this.uploading.set(false);
    }
  }

  protected async save(): Promise<void> {
    const invalid = this.stations.find(
      (s) => !(Number(s.lateMinutes) > Number(s.warnMinutes) && Number(s.warnMinutes) >= 1),
    );
    if (invalid) {
      this.message.set({
        kind: 'error',
        text: `Poste « ${invalid.name} » : le seuil de retard doit dépasser celui d’attention.`,
      });
      return;
    }
    if (!this.name.trim()) {
      this.message.set({kind: 'error', text: 'Indiquez le nom du restaurant.'});
      return;
    }
    this.saving.set(true);
    try {
      await this.restaurant.update({
        name: this.name.trim(),
        logoUrl: this.logoUrl(),
        salleAnnounceDelaySec: Number(this.delay),
        stations: this.stations.map((s) => ({
          ...s,
          warnMinutes: Number(s.warnMinutes),
          lateMinutes: Number(s.lateMinutes),
        })),
      });
      this.message.set({kind: 'success', text: 'Réglages enregistrés.'});
    } catch (e) {
      this.message.set({kind: 'error', text: describeHttpError(e)});
    } finally {
      this.saving.set(false);
    }
  }
}
