import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {RestaurantService} from './restaurant.service';

const CONFIG = {
  name: 'Brasserie du Marché',
  logoUrl: '/logos/logo-cloche.png',
  salleAnnounceDelaySec: 60,
  levels: [{id: 'rdc', name: 'RDC', zones: []}],
  stations: [{id: 'bar', name: 'Bar', position: 0, warnMinutes: 3, lateMinutes: 6}],
};

describe('RestaurantService (configuration partagée)', () => {
  let service: RestaurantService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting()]});
    service = TestBed.inject(RestaurantService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('expose des valeurs vides avant le chargement', () => {
    expect(service.name()).toBe('');
    expect(service.logoUrl()).toBeNull();
    expect(service.stations()).toEqual([]);
    expect(service.levels()).toEqual([]);
  });

  it('ne charge la configuration qu’une fois, même demandée par plusieurs écrans', async () => {
    const a = service.load();
    const b = service.load();
    http.expectOne('/api/restaurant').flush(CONFIG);

    await expect(Promise.all([a, b])).resolves.toEqual([CONFIG, CONFIG]);
    await service.load();
    http.expectNone('/api/restaurant');
    expect(service.name()).toBe('Brasserie du Marché');
    expect(service.station('bar')?.lateMinutes).toBe(6);
    expect(service.station(null)).toBeUndefined();
  });

  it('recharge à la demande (réglages) et réessaie après un échec', async () => {
    const failed = service.load();
    http.expectOne('/api/restaurant').flush(null, {status: 500, statusText: 'Erreur'});
    await expect(failed).rejects.toBeTruthy();

    const retry = service.load();
    http.expectOne('/api/restaurant').flush(CONFIG);
    await retry;

    const forced = service.load(true);
    http.expectOne('/api/restaurant').flush({...CONFIG, name: 'Chez Alice'});
    await forced;
    expect(service.name()).toBe('Chez Alice');
  });

  it('enregistre les réglages et met à jour la configuration partagée', async () => {
    const saved = service.update({name: 'Chez Alice'});
    const req = http.expectOne('/api/restaurant');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({name: 'Chez Alice'});
    req.flush({...CONFIG, name: 'Chez Alice'});

    await saved;
    expect(service.name()).toBe('Chez Alice');
  });

  it('téléverse un logo en multipart et renvoie son URL', async () => {
    const file = new File(['png'], 'logo.png', {type: 'image/png'});

    const uploaded = service.uploadLogo(file);
    const req = http.expectOne('/api/restaurant/logo');
    expect(req.request.body).toBeInstanceOf(FormData);
    expect((req.request.body as FormData).get('logo')).toBe(file);
    req.flush({logoUrl: '/uploads/logo-1.png'});

    await expect(uploaded).resolves.toBe('/uploads/logo-1.png');
  });
});
