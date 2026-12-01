import {ComponentFixture, TestBed} from '@angular/core/testing';
import type {MenuItemWithId} from '../../core/services/menu-api.service';
import {OrderPhotoCarouselComponent} from './order-photo-carousel.component';

const MENU: MenuItemWithId[] = [
  {id: 'steak', name: 'Steak frites', price: 15, category: 'Plats', imageUrl: '/menu/steak.jpg'},
  {id: 'cafe', name: 'Café', price: 3, category: 'Boissons'},
];

describe('OrderPhotoCarouselComponent', () => {
  let fixture: ComponentFixture<OrderPhotoCarouselComponent>;
  let el: HTMLElement;

  async function render(items: {menuItemId: string; quantity: number}[], size: 'card' | 'row' = 'card') {
    fixture = TestBed.createComponent(OrderPhotoCarouselComponent);
    fixture.componentRef.setInput('items', items);
    fixture.componentRef.setInput('menu', MENU);
    fixture.componentRef.setInput('size', size);
    el = fixture.nativeElement;
    await fixture.whenStable();
  }

  const caption = () => el.querySelector('.caption .name')!.textContent!.replace(/\s+/g, ' ').trim();
  async function click(label: string) {
    el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click();
    await fixture.whenStable();
  }

  it('montre la photo et la quantité du premier plat', async () => {
    await render([{menuItemId: 'steak', quantity: 2}]);

    expect(el.querySelector('img')!.getAttribute('src')).toBe('/menu/steak.jpg');
    expect(caption()).toBe('2× Steak frites');
    // Un seul plat : pas de navigation.
    expect(el.querySelector('button.nav')).toBeNull();
  });

  it('fait défiler les plats en boucle dans les deux sens', async () => {
    await render([
      {menuItemId: 'steak', quantity: 2},
      {menuItemId: 'cafe', quantity: 3},
    ]);

    await click('Plat suivant');
    expect(caption()).toBe('3× Café');
    // Plat sans photo : vignette de remplacement.
    expect(el.querySelector('img')).toBeNull();
    expect(el.querySelector('.ph')).not.toBeNull();

    await click('Plat suivant');
    expect(caption()).toBe('2× Steak frites');
    await click('Plat précédent');
    expect(caption()).toBe('3× Café');
  });

  it('affiche l’identifiant d’un plat retiré de la carte', async () => {
    await render([{menuItemId: 'plat-retire', quantity: 1}], 'row');

    expect(caption()).toBe('1× plat-retire');
    expect(el.querySelector('.opc')!.classList).toContain('row');
  });

  it('reste vide sans plat', async () => {
    await render([]);
    expect(caption()).toBe('0×');
  });
});
