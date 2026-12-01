import {
  Component,
  ElementRef,
  HostListener,
  computed,
  inject,
  input,
  output,
  signal,
  viewChildren,
} from '@angular/core';

export type SortIcon = 'time' | 'money' | 'items' | 'table' | 'status' | 'person';
export type SortOption = {value: string; label: string; icon: SortIcon; hint?: string};

/** Tracé (24 × 24, trait) de chaque icône d'option. */
const ICONS: Record<SortIcon, string> = {
  time: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  money: 'M4 7h16v10H4zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM7 12h.01M17 12h.01',
  items: 'M4 6h16M4 12h16M4 18h10',
  table: 'M4 9h16M6 9v10M18 9v10M8 5h8',
  status: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 12l2.5 2.5 4.5-5',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
};

/**
 * Menu de tri aux couleurs de l'app (remplace le <select> natif) : bouton
 * qui annonce le tri courant, liste d'options avec icône et coche.
 * Accessible : rôle listbox, flèches haut/bas, Entrée, Échap, clic extérieur.
 */
@Component({
  selector: 'app-sort-menu',
  template: `
    <button
      type="button"
      class="sm-btn"
      [attr.aria-expanded]="open()"
      aria-haspopup="listbox"
      [attr.aria-label]="label() + ' : ' + (current()?.label ?? '')"
      (click)="toggle()"
      (keydown.arrowdown)="openAt(0, $event)"
    >
      <svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4" /></svg>
      <span class="sm-l">{{ label() }}</span>
      <b>{{ current()?.label }}</b>
      <svg class="i chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    </button>
    @if (open()) {
      <ul class="sm-list" role="listbox" [attr.aria-label]="label()" (keydown)="onKey($event)">
        @for (o of options(); track o.value; let i = $index) {
          <li
            #opt
            role="option"
            tabindex="-1"
            [attr.aria-selected]="o.value === value()"
            [class.on]="o.value === value()"
            (click)="choose(o.value)"
          >
            <svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icon(o.icon)" /></svg>
            <span class="sm-o">
              {{ o.label }}
              @if (o.hint) {
                <small>{{ o.hint }}</small>
              }
            </span>
            @if (o.value === value()) {
              <svg class="i check" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>
            }
          </li>
        }
      </ul>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: inline-block;
    }
    .sm-btn {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-height: 44px;
      padding: 0 12px;
      border-radius: 12px;
      border: 1px solid var(--line-strong);
      background: var(--surface);
      color: var(--fg);
      font: inherit;
      font-size: 14px;
      cursor: pointer;
      white-space: nowrap;
    }
    .sm-btn:hover {
      background: var(--surface-2);
    }
    .sm-btn[aria-expanded='true'] {
      border-color: var(--accent);
      box-shadow: 0 0 0 3px var(--accent-soft);
    }
    .sm-l {
      color: var(--muted);
    }
    .i {
      width: 18px;
      height: 18px;
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
      flex: none;
    }
    .chev {
      color: var(--muted);
      transition: transform 0.15s ease;
    }
    .sm-btn[aria-expanded='true'] .chev {
      transform: rotate(180deg);
    }
    .sm-list {
      position: absolute;
      right: 0;
      top: calc(100% + 6px);
      z-index: 30;
      min-width: 250px;
      margin: 0;
      padding: 6px;
      list-style: none;
      border-radius: 14px;
      background: var(--surface);
      box-shadow:
        var(--shadow),
        0 0 0 1px var(--line);
      animation: sm-in 0.14s ease-out;
    }
    li {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 44px;
      padding: 0 10px;
      border-radius: 10px;
      font-size: 14px;
      color: var(--fg);
      cursor: pointer;
      outline: none;
    }
    li .i {
      color: var(--muted);
    }
    li:hover,
    li:focus-visible {
      background: var(--surface-2);
    }
    li:focus-visible {
      box-shadow: inset 0 0 0 2px var(--accent);
    }
    li.on {
      background: var(--accent-soft);
      color: var(--accent-ink);
      font-weight: 600;
    }
    li.on .i {
      color: var(--accent-ink);
    }
    .sm-o {
      flex: 1;
      display: grid;
    }
    .sm-o small {
      font-weight: 400;
      color: var(--muted);
      font-size: 12px;
    }
    .check {
      margin-left: auto;
    }
    @keyframes sm-in {
      from {
        opacity: 0;
        transform: translateY(-4px);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .sm-list {
        animation: none;
      }
      .chev {
        transition: none;
      }
    }
  `,
})
export class SortMenuComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly options = input.required<SortOption[]>();
  readonly value = input.required<string>();
  readonly label = input('Trier par');
  readonly valueChange = output<string>();
  protected readonly open = signal(false);
  private readonly items = viewChildren<ElementRef<HTMLElement>>('opt');
  protected readonly current = computed(() => this.options().find((o) => o.value === this.value()) ?? null);

  protected icon(name: SortIcon): string {
    return ICONS[name];
  }

  protected toggle(): void {
    if (this.open()) {
      this.open.set(false);
    } else {
      this.openAt(
        Math.max(
          0,
          this.options().findIndex((o) => o.value === this.value()),
        ),
      );
    }
  }

  protected openAt(index: number, e?: Event): void {
    e?.preventDefault();
    this.open.set(true);
    // Le focus va sur l'option courante une fois la liste affichée.
    queueMicrotask(() => setTimeout(() => this.items()[index]?.nativeElement.focus()));
  }

  protected choose(value: string): void {
    this.valueChange.emit(value);
    this.close();
  }

  protected onKey(e: KeyboardEvent): void {
    const els = this.items().map((r) => r.nativeElement);
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') els[Math.min(els.length - 1, i + 1)]?.focus();
    else if (e.key === 'ArrowUp') els[Math.max(0, i - 1)]?.focus();
    else if (e.key === 'Home') els[0]?.focus();
    else if (e.key === 'End') els[els.length - 1]?.focus();
    else if (e.key === 'Enter' || e.key === ' ') {
      if (i >= 0) this.choose(this.options()[i].value);
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      this.close();
      return;
    } else return;
    e.preventDefault();
  }

  private close(): void {
    this.open.set(false);
    this.host.nativeElement.querySelector<HTMLButtonElement>('.sm-btn')?.focus();
  }

  @HostListener('document:pointerdown', ['$event'])
  protected onOutside(e: PointerEvent): void {
    if (this.open() && !this.host.nativeElement.contains(e.target as Node)) this.open.set(false);
  }
}
