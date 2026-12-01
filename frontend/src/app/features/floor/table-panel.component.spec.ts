import {HttpErrorResponse} from '@angular/common/http';
import {signal} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {Router, provideRouter} from '@angular/router';
import type {RestaurantTable, SessionUser, UserRole} from '@resto/shared';
import {AuthService} from '../../core/services/auth.service';
import {FloorStateService} from '../../core/services/floor-state.service';
import type {OrderWithId} from '../../core/services/orders-api.service';
import {RestaurantService} from '../../core/services/restaurant.service';
import {TablesApiService} from '../../core/services/tables-api.service';
import {TablePanelComponent} from './table-panel.component';

const table = (overrides: Partial<RestaurantTable> = {}): RestaurantTable => ({
  number: 5,
  capacity: 4,
  zone: 'terrasse',
  x: 0,
  z: 0,
  rotation: 0,
  shape: 'round',
  status: 'free',
  guests: 0,
  groupName: null,
  occupiedSince: null,
  reservationName: null,
  reservationTime: null,
  reservationGuests: null,
  updatedAt: new Date(),
  ...overrides,
});

const order = (id: string, status: OrderWithId['status']): OrderWithId => ({
  id,
  tableNumber: 5,
  waiterId: 'seed-waiter',
  items: [{menuItemId: 'steak', quantity: 2, constraints: []}],
  status,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});

describe('TablePanelComponent', () => {
  let fixture: ComponentFixture<TablePanelComponent>;
  let el: HTMLElement;
  let api: Record<'seat' | 'updateGuests' | 'release' | 'reserve' | 'cancelReservation', ReturnType<typeof vi.fn>>;
  let floor: {applyTable: ReturnType<typeof vi.fn>; resync: ReturnType<typeof vi.fn>};

  async function render(t: RestaurantTable, role: UserRole = 'waiter', orders: OrderWithId[] = []) {
    const user: SessionUser = {id: `seed-${role}`, name: role, role};
    api = {
      seat: vi.fn().mockResolvedValue(table({status: 'occupied', guests: 2})),
      updateGuests: vi.fn().mockResolvedValue(table({status: 'occupied', guests: 3})),
      release: vi.fn().mockResolvedValue(table()),
      reserve: vi.fn().mockResolvedValue(table({status: 'reserved'})),
      cancelReservation: vi.fn().mockResolvedValue(table()),
    };
    floor = {applyTable: vi.fn(), resync: vi.fn().mockResolvedValue(undefined)};
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {provide: TablesApiService, useValue: api},
        {provide: FloorStateService, useValue: floor},
        {provide: AuthService, useValue: {user: signal(user)}},
        {provide: RestaurantService, useValue: {levels: signal([])}},
      ],
    });
    fixture = TestBed.createComponent(TablePanelComponent);
    fixture.componentRef.setInput('table', t);
    fixture.componentRef.setInput('orders', orders);
    fixture.componentRef.setInput('menu', [{id: 'steak', name: 'Steak frites', price: 15, category: 'Plats'}]);
    fixture.componentRef.setInput('waiterNames', {});
    el = fixture.nativeElement;
    await fixture.whenStable();
  }

  const button = (text: string | RegExp) => {
    const found = [...el.querySelectorAll('button')].find((b) =>
      typeof text === 'string' ? b.textContent!.trim().startsWith(text) : text.test(b.textContent!.trim()),
    );
    if (!found) throw new Error(`Bouton introuvable : ${text}`);
    return found;
  };
  const byLabel = (label: string) => el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  const notice = () => el.querySelector('.notice');

  async function click(target: HTMLElement) {
    target.click();
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.componentInstance['busy']()).toBe(false);
    });
  }

  it('affiche le numéro, la zone et la capacité', async () => {
    await render(table());

    expect(el.querySelector('h2')!.textContent).toBe('Table 5');
    expect(el.querySelector('.title p')!.textContent).toContain('Terrasse · 4 places');
    expect(el.querySelector('.status')!.textContent).toBe('Libre');
  });

  describe('table libre', () => {
    it('installe les clients et affiche la confirmation', async () => {
      await render(table());

      await click(button('Installer 2 personnes'));

      expect(api.seat).toHaveBeenCalledWith(5, 2, 'free', '');
      expect(floor.applyTable).toHaveBeenCalledWith(expect.objectContaining({status: 'occupied'}));
      expect(notice()!.textContent).toBe('2 personnes installées à la table 5.');
    });

    it('borne le nombre de personnes entre 1 et la capacité', async () => {
      await render(table({capacity: 4}));

      for (let i = 0; i < 5; i++) byLabel('Plus').click();
      fixture.detectChanges();
      expect(button(/^Installer/).textContent!.trim()).toBe('Installer 4 personnes');

      for (let i = 0; i < 6; i++) byLabel('Moins').click();
      fixture.detectChanges();
      expect(button(/^Installer/).textContent!.trim()).toBe('Installer 1 personne');
    });

    it('exige un nom pour réserver, sans appeler le serveur', async () => {
      await render(table());

      await click(button('Réserver'));

      expect(api.reserve).not.toHaveBeenCalled();
      expect(notice()!.textContent).toBe('Indiquez le nom de la réservation.');
      expect(notice()!.classList).toContain('error');
    });

    it('réserve au nom indiqué', async () => {
      await render(table());
      const name = el.querySelector<HTMLInputElement>('input[aria-label="Nom de la réservation"]')!;
      name.value = '  M. Martin ';
      name.dispatchEvent(new Event('input'));
      await fixture.whenStable();

      await click(button('Réserver'));

      expect(api.reserve).toHaveBeenCalledWith(5, 'M. Martin', expect.any(Date), 2);
      expect(notice()!.textContent).toBe('Table 5 réservée pour M. Martin.');
    });

    it("affiche l'erreur du serveur et se réaligne sur son état (conflit)", async () => {
      await render(table());
      api.seat.mockRejectedValue(
        new HttpErrorResponse({status: 409, error: {message: 'La table 5 a changé entre-temps.'}}),
      );

      await click(button('Installer'));

      expect(notice()!.textContent).toBe('La table 5 a changé entre-temps.');
      expect(floor.applyTable).not.toHaveBeenCalled();
      expect(floor.resync).toHaveBeenCalled();
    });
  });

  describe('table réservée', () => {
    it("enregistre l'arrivée avec le nombre de personnes prévu", async () => {
      await render(
        table({status: 'reserved', reservationName: 'M. Martin', reservationGuests: 3, reservationTime: new Date()}),
      );

      await click(button('Accueillir les clients'));

      expect(api.seat).toHaveBeenCalledWith(5, 3, 'reserved', '');
      expect(notice()!.textContent).toBe('Arrivée enregistrée : 3 personnes à la table 5.');
    });

    it("demande confirmation avant d'annuler la réservation", async () => {
      await render(table({status: 'reserved', reservationName: 'M. Martin', reservationTime: new Date()}));

      await click(button('Annuler la réservation'));
      expect(api.cancelReservation).not.toHaveBeenCalled();
      expect(el.querySelector('[role="alertdialog"]')!.textContent).toContain(
        'La réservation de M. Martin est supprimée',
      );

      await click(el.querySelector<HTMLButtonElement>('.confirm .danger-solid')!);
      expect(api.cancelReservation).toHaveBeenCalledWith(5);
    });
  });

  describe('table occupée', () => {
    const occupied = table({status: 'occupied', guests: 2, occupiedSince: new Date(Date.now() - 35 * 60_000)});

    it("affiche l'occupation et ajuste le nombre de personnes", async () => {
      await render(occupied);

      expect(el.querySelector('.occupancy-text')!.textContent).toContain('installées depuis 35 min');
      await click(byLabel('Ajouter une personne'));

      expect(api.updateGuests).toHaveBeenCalledWith(5, 3);
    });

    it('libère la table après confirmation', async () => {
      await render(occupied);

      await click(button('Libérer la table'));
      expect(api.release).not.toHaveBeenCalled();

      await click(el.querySelector<HTMLButtonElement>('.confirm .danger-solid')!);
      expect(api.release).toHaveBeenCalledWith(5);
      expect(notice()!.textContent).toBe('Table 5 libérée.');
    });

    it('rappelle les commandes encore en cours', async () => {
      await render(occupied, 'waiter', [order('o1', 'pending'), order('o2', 'ready'), order('o3', 'served')]);

      expect(el.querySelector('.foot-hint')!.textContent).toContain('ses 2 commandes seront servies ou annulées');
    });

    it('accorde le rappel au singulier pour une seule commande', async () => {
      await render(occupied, 'waiter', [order('o1', 'in_preparation')]);

      const hint = el.querySelector('.foot-hint')!.textContent!;
      expect(hint).toContain('quand sa commande sera servie ou annulée.');
      expect(hint).not.toContain('ses 1');
    });

    it('ouvre la prise de commande pré-remplie pour le serveur', async () => {
      await render(occupied);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

      button('Nouvelle commande').click();

      expect(navigate).toHaveBeenCalledWith(['/orders'], {queryParams: {table: 5}});
    });

    it("n'affiche pas « Nouvelle commande » au responsable", async () => {
      await render(occupied, 'manager');
      expect(() => button('Nouvelle commande')).toThrow();
      expect(button('Libérer la table')).toBeTruthy();
    });
  });

  it('la cuisine consulte sans pouvoir agir', async () => {
    await render(table({status: 'occupied', guests: 2}), 'cook');

    expect(el.querySelector('.foot-hint')!.textContent).toContain('Consultation seule');
    expect(byLabel('Ajouter une personne')).toBeNull();
    expect(() => button('Libérer la table')).toThrow();
  });

  it('Échap ferme la confirmation, puis le panneau', async () => {
    await render(table({status: 'occupied', guests: 2}));
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);

    await click(button('Libérer la table'));
    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));
    fixture.detectChanges();
    expect(el.querySelector('[role="alertdialog"]')).toBeNull();
    expect(closed).not.toHaveBeenCalled();

    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));
    expect(closed).toHaveBeenCalledTimes(1);
  });
});
