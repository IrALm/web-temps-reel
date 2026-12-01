import {TestBed} from '@angular/core/testing';
import {ThemeService} from './theme.service';

const KEY = 'rc-theme';

/** Préférence système simulée (prefers-color-scheme), modifiable pendant le test. */
function stubSystemTheme(dark: boolean) {
  let listener: ((e: {matches: boolean}) => void) | null = null;
  vi.stubGlobal('matchMedia', () => ({
    matches: dark,
    addEventListener: (_: string, fn: (e: {matches: boolean}) => void) => (listener = fn),
  }));
  return {change: (matches: boolean) => listener?.({matches})};
}

describe('ThemeService (apparence claire, sombre ou système)', () => {
  const root = () => document.documentElement;

  afterEach(() => {
    localStorage.clear();
    root().removeAttribute('data-theme');
    vi.unstubAllGlobals();
  });

  it('suit le système par défaut, sans forcer de thème', () => {
    stubSystemTheme(true);
    const theme = TestBed.inject(ThemeService);

    expect(theme.mode()).toBe('system');
    expect(theme.isDark()).toBe(true);
    expect(root().hasAttribute('data-theme')).toBe(false);
  });

  it('réagit en direct à un changement du thème système', () => {
    const system = stubSystemTheme(false);
    const theme = TestBed.inject(ThemeService);

    system.change(true);

    expect(theme.isDark()).toBe(true);
  });

  it('reprend le choix mémorisé sur l’appareil', () => {
    stubSystemTheme(false);
    localStorage.setItem(KEY, 'dark');

    const theme = TestBed.inject(ThemeService);

    expect(theme.mode()).toBe('dark');
    expect(root().getAttribute('data-theme')).toBe('dark');
  });

  it('ignore une valeur mémorisée inconnue', () => {
    stubSystemTheme(false);
    localStorage.setItem(KEY, 'fluo');

    expect(TestBed.inject(ThemeService).mode()).toBe('system');
  });

  it('applique et mémorise un choix, et l’oublie en revenant au système', () => {
    stubSystemTheme(false);
    const theme = TestBed.inject(ThemeService);

    theme.set('light');
    expect(root().getAttribute('data-theme')).toBe('light');
    expect(localStorage.getItem(KEY)).toBe('light');

    theme.set('system');
    expect(root().hasAttribute('data-theme')).toBe(false);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('bascule depuis le thème affiché (système sombre → clair)', () => {
    stubSystemTheme(true);
    const theme = TestBed.inject(ThemeService);

    theme.toggle();
    expect(theme.mode()).toBe('light');
    theme.toggle();
    expect(theme.mode()).toBe('dark');
  });
});
