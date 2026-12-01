import {alertWith, readAlertMode, saveAlertMode, vibrate} from './alerts';

describe('alertes', () => {
  const KEY = 'test:alert-mode';

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('readAlertMode / saveAlertMode', () => {
    it('relit le mode enregistré', () => {
      saveAlertMode(KEY, 'voix');
      expect(readAlertMode(KEY, 'bip')).toBe('voix');
    });

    it('utilise la valeur par défaut si rien ou une valeur inconnue est stockée', () => {
      expect(readAlertMode(KEY, 'muet')).toBe('muet');
      localStorage.setItem(KEY, 'fanfare');
      expect(readAlertMode(KEY, 'bip')).toBe('bip');
    });

    it('ne plante pas si le stockage est indisponible (navigation privée)', () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('SecurityError');
      });
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });

      expect(() => saveAlertMode(KEY, 'bip')).not.toThrow();
      expect(readAlertMode(KEY, 'voix')).toBe('voix');
    });
  });

  describe('alertWith', () => {
    it('lit le texte à voix haute en mode « voix »', () => {
      const speak = vi.fn();
      vi.stubGlobal('speechSynthesis', {speak, getVoices: () => [{lang: 'fr-FR'}]});
      vi.stubGlobal(
        'SpeechSynthesisUtterance',
        class {
          lang = '';
          rate = 1;
          voice: unknown = null;
          constructor(public text: string) {}
        },
      );

      alertWith('voix', 'Table 7 prête');

      expect(speak).toHaveBeenCalledTimes(1);
      expect(speak.mock.calls[0][0]).toMatchObject({text: 'Table 7 prête', lang: 'fr-FR'});
    });

    it('reste silencieux en mode « muet »', () => {
      const speak = vi.fn();
      vi.stubGlobal('speechSynthesis', {speak, getVoices: () => []});

      alertWith('muet', 'Table 7 prête');

      expect(speak).not.toHaveBeenCalled();
    });

    it('ne plante pas en mode « bip » sans Web Audio (jsdom, vieux navigateurs)', () => {
      expect(() => alertWith('bip', 'Table 7 prête')).not.toThrow();
    });
  });

  it('vibre avec le motif court quand l’appareil le permet', () => {
    const vibrateSpy = vi.fn();
    Object.defineProperty(navigator, 'vibrate', {value: vibrateSpy, configurable: true});

    vibrate();

    expect(vibrateSpy).toHaveBeenCalledWith([180, 80, 180]);
  });
});
