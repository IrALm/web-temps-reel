import {HttpClient} from '@angular/common/http';
import {Injectable, inject} from '@angular/core';
import {firstValueFrom} from 'rxjs';
import {restaurantTableSchema, type RestaurantTable} from '@resto/shared';
import {API_BASE_URL} from '../config';

/** Actions métier sur les tables — le serveur valide l'état, la capacité et le rôle. */
@Injectable({providedIn: 'root'})
export class TablesApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${API_BASE_URL}/tables`;

  async list(): Promise<RestaurantTable[]> {
    const raw = await firstValueFrom(this.http.get<unknown[]>(this.base));
    return raw.map((t) => restaurantTableSchema.parse(t));
  }

  seat(number: number, guests: number, expectedStatus: 'free' | 'reserved', groupName?: string) {
    return this.post(`${number}/seat`, {guests, expectedStatus, groupName: groupName || undefined});
  }

  async updateGuests(number: number, guests: number): Promise<RestaurantTable> {
    return restaurantTableSchema.parse(
      await firstValueFrom(this.http.patch(`${this.base}/${number}/guests`, {guests})),
    );
  }

  release(number: number) {
    return this.post(`${number}/release`, {});
  }

  reserve(number: number, name: string, time: Date, guests: number) {
    return this.post(`${number}/reserve`, {name, time: time.toISOString(), guests});
  }

  cancelReservation(number: number) {
    return this.post(`${number}/cancel-reservation`, {});
  }

  /** Chaque action renvoie l'état de la table après coup. */
  private async post(path: string, body: unknown): Promise<RestaurantTable> {
    return restaurantTableSchema.parse(await firstValueFrom(this.http.post(`${this.base}/${path}`, body)));
  }
}
