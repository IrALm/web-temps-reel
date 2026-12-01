import {registerLocaleData} from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import {LOCALE_ID} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import type {OrderStatus} from '@resto/shared';
import type {MenuItemWithId} from '../../core/services/menu-api.service';
import type {OrderWithId} from '../../core/services/orders-api.service';
import {ManagerOrdersComponent} from './manager-orders.component';

const MENU: MenuItemWithId[] = [
  {id: 'steak', name: 'Steak frites', price: 15, category: 'Plats', imageUrl: '/menu/steak.jpg'},
  {id: 'creme', name: 'Crème brûlée', price: 7, category: 'Desserts', imageUrl: '/menu/creme.jpg'},
  {id: 'cafe', name: 'Café', price: 3, category: 'Boissons'},
  {id: 'salade', name: 'Salade César', price: 11, category: 'Entrées', imageUrl: '/menu/salade.jpg'},
];
const NAMES = {w1: 'Bob Waiter', w2: 'Inès Waiter'};

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const order = (
  id: string,
  tableNumber: number,
  status: OrderStatus,
  waiterId: string,
  minutes: number,
  items: [string, number, string[]?][],
): OrderWithId => ({
  id,
  tableNumber,
  status,
  waiterId,
  items: items.map(([menuItemId, quantity, constraints = []]) => ({menuItemId, quantity, constraints})),
  createdAt: ago(minutes),
  updatedAt: ago(minutes),
});

/** Du plus récent au plus ancien : o5, o4, o1, o2, o3. */
const ORDERS = [
  order('o1', 12, 'pending', 'w1', 10, [['steak', 2, ['saignant']]]), // 30 €
  order('o2', 3, 'ready', 'w2', 30, [['creme', 1]]), // 7 €
  order('o3', 12, 'served', 'w1', 120, [['cafe', 3]]), // 9 €
  order('o4', 7, 'cancelled', 'w2', 5, [['steak', 1]]), // 15 €, annulée
  order('o5', 3, 'in_preparation', 'w1', 1, [['salade', 1]]), // 11 €
];

describe('ManagerOrdersComponent (vue du responsable)', () => {
  let fixture: ComponentFixture<ManagerOrdersComponent>;
  let el: HTMLElement;

  async function render(confirmingCancel: string | null = null) {
    fixture = TestBed.createComponent(ManagerOrdersComponent);
    fixture.componentRef.setInput('orders', ORDERS);
    fixture.componentRef.setInput('menu', MENU);
    fixture.componentRef.setInput('names', NAMES);
    fixture.componentRef.setInput('confirmingCancel', confirmingCancel);
    el = fixture.nativeElement;
    await fixture.whenStable();
  }

  const tables = () => [...el.querySelectorAll('.orow .tbadge')].map((b) => Number(b.textContent));
  const ids = () => [...el.querySelectorAll('.orow .code')].map((c) => c.textContent!.trim());
  const button = (text: string) =>
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent!.trim() === text)!;
  const chip = (label: string) =>
    [...el.querySelectorAll<HTMLButtonElement>('.chips .chip')].find((b) => b.textContent!.includes(label))!;
  async function search(text: string) {
    const input = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  beforeEach(async () => {
    // Comme dans app.config.ts : montants et dates au format français.
    registerLocaleData(localeFr);
    TestBed.configureTestingModule({providers: [{provide: LOCALE_ID, useValue: 'fr'}]});
    await render();
  });

  it('résume le service : en cuisine, prêtes, servies, chiffre hors annulations', () => {
    const kpis = [...el.querySelectorAll('.kpi')].map((k) => [
      k.querySelector('.kpi-l')!.textContent,
      k.querySelector('.kpi-v')!.textContent!.replace(/\s/g, ' '),
    ]);

    expect(kpis).toEqual([
      ['En cuisine', '2'],
      ['Prêtes au passe', '1'],
      ['Servies', '1'],
      ['Chiffre du service', '57 €'],
    ]);
  });

  it('compte les commandes de chaque filtre de statut', () => {
    const counts = [...el.querySelectorAll('.chips .chip')].map((c) => c.textContent!.replace(/\s+/g, ' ').trim());
    expect(counts.join(' | ')).toMatch(/Toutes 5 \| En cuisine 2 \| Prêtes 1 \| Servies 1 \| Annulées 1/);
  });

  it('liste les commandes de la plus récente à la plus ancienne', () => {
    expect(tables()).toEqual([3, 7, 12, 3, 12]);
  });

  describe('recherche', () => {
    it.each([
      ['creme', ['O2']],
      ['t12', ['O1', 'O3']],
      ['bob', ['O5', 'O1', 'O3']],
      ['saignant', ['O1']],
      ['prete', ['O2']],
      ['bob steak', ['O1']],
    ])('« %s »', async (text, expected) => {
      await search(text);
      expect(ids()).toEqual(expected.map((id) => `#${id}`));
    });

    it('affiche un état vide avec un raccourci pour effacer les filtres', async () => {
      await search('homard');

      expect(el.querySelector('.olist .none')!.textContent).toContain('Aucune commande ne correspond.');
      el.querySelector<HTMLButtonElement>('.olist .none .link')!.click();
      await fixture.whenStable();
      expect(tables()).toHaveLength(5);
    });
  });

  it('filtre par statut puis efface les filtres', async () => {
    chip('Prêtes').click();
    await fixture.whenStable();
    expect(ids()).toEqual(['#O2']);
    expect(chip('Prêtes').getAttribute('aria-pressed')).toBe('true');

    chip('En cuisine').click();
    await fixture.whenStable();
    expect(ids()).toEqual(['#O5', '#O1']);

    button('Effacer les filtres').click();
    await fixture.whenStable();
    expect(tables()).toHaveLength(5);
  });

  describe('tri par colonne', () => {
    const header = (name: string) =>
      [...el.querySelectorAll<HTMLButtonElement>('.olist-head button')].find((b) => b.textContent!.trim() === name)!;

    it('par table (croissant, les plus récentes d’abord à égalité), puis inversé au second clic', async () => {
      header('Table').click();
      await fixture.whenStable();
      expect(tables()).toEqual([3, 3, 7, 12, 12]);
      expect(ids().slice(0, 2)).toEqual(['#O5', '#O2']);
      expect(header('Table').getAttribute('aria-sort')).toBe('ascending');
      expect(header('Heure').getAttribute('aria-sort')).toBe('none');

      header('Table').click();
      await fixture.whenStable();
      expect(tables()).toEqual([12, 12, 7, 3, 3]);
      expect(header('Table').getAttribute('aria-sort')).toBe('descending');
    });

    it('par montant (décroissant d’abord)', async () => {
      header('Montant').click();
      await fixture.whenStable();
      expect(ids()).toEqual(['#O1', '#O4', '#O5', '#O3', '#O2']);
    });

    it('par statut, du plus urgent au terminé', async () => {
      header('Statut').click();
      await fixture.whenStable();
      expect(ids()).toEqual(['#O1', '#O5', '#O2', '#O3', '#O4']);
    });

    it('par serveur (prénom)', async () => {
      header('Serveur').click();
      await fixture.whenStable();
      expect(ids()).toEqual(['#O5', '#O1', '#O3', '#O4', '#O2']);
    });

    it('depuis le menu de tri', async () => {
      el.querySelector<HTMLButtonElement>('.sm-btn')!.click();
      await fixture.whenStable();
      [...el.querySelectorAll<HTMLElement>('[role="option"]')]
        .find((o) => o.textContent!.includes('Plus anciennes'))!
        .click();
      await fixture.whenStable();

      expect(ids()).toEqual(['#O3', '#O2', '#O1', '#O4', '#O5']);
      expect(el.querySelector('.sm-btn')!.getAttribute('aria-label')).toBe('Trier par : Plus anciennes');
    });
  });

  it('affiche montant, serveur, précisions et ancienneté de chaque commande', () => {
    const first = el.querySelectorAll('.orow')[2]; // o1
    expect(first.querySelector('.o-amount')!.textContent!.replace(/\s/g, ' ')).toBe('30,00 €');
    expect(first.querySelector('.o-waiter')!.textContent).toContain('Bob');
    expect(first.textContent).toContain('saignant');
    expect(first.querySelector('.o-time small')!.textContent).toBe('il y a 10 min');
    expect(el.querySelectorAll('.orow')[4].querySelector('.o-time small')!.textContent).toBe('il y a 2 h 00');
  });

  it('remonte les actions au parent avec le bon statut', () => {
    const advanced: unknown[] = [];
    const cancelled: OrderWithId[] = [];
    fixture.componentInstance.advance.subscribe((e) => advanced.push({id: e.order.id, status: e.status}));
    fixture.componentInstance.cancel.subscribe((o) => cancelled.push(o));

    button('Commencer').click();
    button('Prête').click();
    button('Servie').click();
    el.querySelector<HTMLButtonElement>('button[aria-label="Annuler de la commande de la table 12"]')!.click();

    expect(advanced).toEqual([
      {id: 'o1', status: 'in_preparation'},
      {id: 'o5', status: 'ready'},
      {id: 'o2', status: 'served'},
    ]);
    expect(cancelled.map((o) => o.id)).toEqual(['o1']);
  });

  it('n’offre aucune action sur une commande servie ou annulée', () => {
    const rows = [...el.querySelectorAll('.orow')];
    expect(rows[1].querySelectorAll('.o-acts button')).toHaveLength(0); // o4 annulée
    expect(rows[4].querySelectorAll('.o-acts button')).toHaveLength(0); // o3 servie
  });

  it('demande confirmation sur la commande en cours d’annulation', async () => {
    await render('o1');
    const confirm = el.querySelector('button[aria-label="Confirmer l\'annulation de la commande de la table 12"]')!;
    expect(confirm.textContent!.trim()).toBe('Confirmer ?');
    expect(confirm.classList).toContain('danger-solid');
  });

  it('regroupe les commandes par table dans la vue « Par table »', async () => {
    el.querySelector<HTMLButtonElement>('button[aria-label="Vue par table"]')!.click();
    await fixture.whenStable();

    const boards = [...el.querySelectorAll<HTMLElement>('section.board')];
    expect(boards.map((b) => b.getAttribute('aria-label'))).toEqual(['Table 3', 'Table 7', 'Table 12']);
    expect(boards[0].querySelector('.board-head')!.textContent).toContain('2 commandes');
    expect(boards[2].textContent).toContain('saignant');
    expect(boards[0].querySelectorAll('button')).not.toHaveLength(0);
  });
});
