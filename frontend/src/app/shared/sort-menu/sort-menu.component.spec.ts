import {ComponentFixture, TestBed} from '@angular/core/testing';
import {type SortOption, SortMenuComponent} from './sort-menu.component';

const OPTIONS: SortOption[] = [
  {value: 'time:desc', label: 'Plus récentes', icon: 'time'},
  {value: 'total:desc', label: 'Montant décroissant', icon: 'money', hint: 'Les plus grosses additions d’abord'},
  {value: 'table:asc', label: 'N° de table', icon: 'table'},
];

describe('SortMenuComponent (menu de tri accessible)', () => {
  let fixture: ComponentFixture<SortMenuComponent>;
  let el: HTMLElement;
  let chosen: string[];

  beforeEach(async () => {
    fixture = TestBed.createComponent(SortMenuComponent);
    fixture.componentRef.setInput('options', OPTIONS);
    fixture.componentRef.setInput('value', 'total:desc');
    chosen = [];
    fixture.componentInstance.valueChange.subscribe((v) => chosen.push(v));
    el = fixture.nativeElement;
    document.body.appendChild(el);
    await fixture.whenStable();
  });

  afterEach(() => el.remove());

  const button = () => el.querySelector<HTMLButtonElement>('.sm-btn')!;
  const options = () => [...el.querySelectorAll<HTMLElement>('[role="option"]')];
  const keydown = (key: string) =>
    el.querySelector('[role="listbox"]')!.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true}));
  async function open() {
    button().click();
    await fixture.whenStable();
    // Le focus est posé sur l'option courante juste après l'ouverture.
    await vi.waitFor(() => expect(document.activeElement).toBe(options()[1]));
  }

  it('annonce le tri courant sur le bouton, liste fermée', () => {
    expect(button().getAttribute('aria-label')).toBe('Trier par : Montant décroissant');
    expect(button().getAttribute('aria-expanded')).toBe('false');
    expect(el.querySelector('[role="listbox"]')).toBeNull();
  });

  it('ouvre la liste sur l’option courante, cochée, avec son aide', async () => {
    await open();

    expect(button().getAttribute('aria-expanded')).toBe('true');
    expect(options().map((o) => o.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
    expect(options()[1].textContent).toContain('Les plus grosses additions d’abord');
  });

  it('choisit une option au clic et referme', async () => {
    await open();

    options()[2].click();
    await fixture.whenStable();

    expect(chosen).toEqual(['table:asc']);
    expect(el.querySelector('[role="listbox"]')).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it('se pilote au clavier : flèches, Début/Fin, Entrée', async () => {
    await open();

    keydown('ArrowDown');
    expect(document.activeElement).toBe(options()[2]);
    keydown('ArrowDown'); // reste sur la dernière
    expect(document.activeElement).toBe(options()[2]);
    keydown('Home');
    expect(document.activeElement).toBe(options()[0]);
    keydown('End');
    keydown('ArrowUp');
    expect(document.activeElement).toBe(options()[1]);
    keydown('Enter');

    expect(chosen).toEqual(['total:desc']);
  });

  it('se referme avec Échap ou un clic à l’extérieur, sans rien choisir', async () => {
    await open();
    keydown('Escape');
    await fixture.whenStable();
    expect(el.querySelector('[role="listbox"]')).toBeNull();

    await open();
    document.body.dispatchEvent(new Event('pointerdown', {bubbles: true}));
    await fixture.whenStable();
    expect(el.querySelector('[role="listbox"]')).toBeNull();
    expect(chosen).toEqual([]);
  });

  it('s’ouvre avec la flèche bas depuis le bouton, et se referme au second clic', async () => {
    button().dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown'}));
    await fixture.whenStable();
    expect(el.querySelector('[role="listbox"]')).not.toBeNull();

    button().click();
    await fixture.whenStable();
    expect(el.querySelector('[role="listbox"]')).toBeNull();
  });
});
