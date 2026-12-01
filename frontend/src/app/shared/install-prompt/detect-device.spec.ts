import {detectDevice} from './install-prompt.component';

/** User-agents réels (abrégés aux parties utiles). */
const UA = {
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0 Mobile/15E148 Safari/604.1',
  ipadOs:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36',
  androidSamsung:
    'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0 Mobile Safari/537.36',
  windowsEdge:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 Edg/126.0',
  windowsFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0',
  macOpera:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 OPR/111.0',
};

describe('detectDevice (installation de la PWA)', () => {
  it.each([
    ['iPhone Safari', UA.iphoneSafari, 0, 'ios', 'safari'],
    ['iPhone Chrome', UA.iphoneChrome, 5, 'ios', 'chrome'],
    ['iPad (se présente comme un Mac, mais tactile)', UA.ipadOs, 5, 'ios', 'safari'],
    ['Mac Safari (non tactile)', UA.ipadOs, 0, 'desktop', 'safari'],
    ['Android Chrome', UA.androidChrome, 5, 'android', 'chrome'],
    ['Android Samsung Internet', UA.androidSamsung, 5, 'android', 'samsung'],
    ['Windows Edge', UA.windowsEdge, 0, 'desktop', 'edge'],
    ['Windows Firefox', UA.windowsFirefox, 0, 'desktop', 'firefox'],
    ['Mac Opera', UA.macOpera, 0, 'desktop', 'opera'],
    ['navigateur inconnu', 'curl/8.0', 0, 'desktop', 'autre'],
  ])('%s', (_name, ua, touchPoints, device, browser) => {
    expect(detectDevice(ua, touchPoints)).toEqual({device, browser});
  });
});
