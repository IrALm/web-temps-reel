import {HttpClient} from '@angular/common/http';
import {Injectable, computed, inject, signal} from '@angular/core';
import {firstValueFrom} from 'rxjs';
import type {KitchenStation, RestaurantConfig, UpdateRestaurant} from '@resto/shared';
import {API_BASE_URL} from '../config';

/** Seuils par défaut si un plat n'a pas de poste (mêmes valeurs que la base). */
export const DEFAULT_WARN_MIN = 8;
export const DEFAULT_LATE_MIN = 15;

/**
 * Configuration du restaurant (nom, logo, niveaux, zones, postes de cuisine),
 * chargée une fois et partagée par tous les écrans.
 */
@Injectable({providedIn: 'root'})
export class RestaurantService {
  private readonly http = inject(HttpClient);
  private loading: Promise<RestaurantConfig> | null = null;

  readonly config = signal<RestaurantConfig | null>(null);
  readonly name = computed(() => this.config()?.name ?? '');
  readonly logoUrl = computed(() => this.config()?.logoUrl ?? null);
  readonly stations = computed<KitchenStation[]>(() => this.config()?.stations ?? []);
  readonly levels = computed(() => this.config()?.levels ?? []);

  /** Charge la configuration (une seule requête, même si plusieurs écrans la demandent). */
  load(force = false): Promise<RestaurantConfig> {
    if (!this.loading || force) {
      this.loading = firstValueFrom(this.http.get<RestaurantConfig>(`${API_BASE_URL}/restaurant`)).then(
        (c) => {
          this.config.set(c);
          return c;
        },
        (e) => {
          this.loading = null;
          throw e;
        },
      );
    }
    return this.loading;
  }

  async update(input: UpdateRestaurant): Promise<RestaurantConfig> {
    const c = await firstValueFrom(this.http.patch<RestaurantConfig>(`${API_BASE_URL}/restaurant`, input));
    this.config.set(c);
    return c;
  }

  async uploadLogo(file: File): Promise<string> {
    const body = new FormData();
    body.append('logo', file);
    const res = await firstValueFrom(this.http.post<{logoUrl: string}>(`${API_BASE_URL}/restaurant/logo`, body));
    return res.logoUrl;
  }

  station(id: string | null | undefined): KitchenStation | undefined {
    return id ? this.stations().find((s) => s.id === id) : undefined;
  }
}
