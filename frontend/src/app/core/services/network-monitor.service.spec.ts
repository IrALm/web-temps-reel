import {TestBed} from '@angular/core/testing';
import {NetworkMonitorService} from './network-monitor.service';

describe('NetworkMonitorService', () => {
  const entry = (label: string) =>
    ({strategy: 'polling', kind: 'request', label, latencyMs: 12, status: '200'}) as const;

  it('ajoute les entrées en tête, avec un identifiant et un horodatage', () => {
    const monitor = TestBed.inject(NetworkMonitorService);

    monitor.record(entry('GET /orders #1'));
    monitor.record(entry('GET /orders #2'));

    const [last, first] = monitor.entries();
    expect(last).toMatchObject({id: 2, label: 'GET /orders #2'});
    expect(first).toMatchObject({id: 1, label: 'GET /orders #1'});
    expect(last.timestamp).toBeInstanceOf(Date);
  });

  it('ne garde que les 200 dernières entrées', () => {
    const monitor = TestBed.inject(NetworkMonitorService);

    for (let i = 1; i <= 250; i++) monitor.record(entry(`#${i}`));

    expect(monitor.entries()).toHaveLength(200);
    expect(monitor.entries()[0].label).toBe('#250');
    expect(monitor.entries().at(-1)!.label).toBe('#51');
  });

  it('clear() vide le journal', () => {
    const monitor = TestBed.inject(NetworkMonitorService);
    monitor.record(entry('x'));

    monitor.clear();

    expect(monitor.entries()).toEqual([]);
  });
});
