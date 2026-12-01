import {signal} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {NetworkMonitorService} from '../../core/services/network-monitor.service';
import {RealtimeOrdersService} from '../../core/services/realtime-orders.service';
import {PerformancePanelComponent} from './performance-panel.component';

describe('PerformancePanelComponent et sélecteur de mode', () => {
  let fixture: ComponentFixture<PerformancePanelComponent>;
  let el: HTMLElement;
  let realtime: {mode: ReturnType<typeof signal<string>>; setMode: ReturnType<typeof vi.fn>};
  let monitor: NetworkMonitorService;

  beforeEach(async () => {
    realtime = {mode: signal('websocket'), setMode: vi.fn().mockResolvedValue(undefined)};
    TestBed.configureTestingModule({providers: [{provide: RealtimeOrdersService, useValue: realtime}]});
    monitor = TestBed.inject(NetworkMonitorService);
    fixture = TestBed.createComponent(PerformancePanelComponent);
    fixture.componentRef.setInput('open', true);
    el = fixture.nativeElement;
    await fixture.whenStable();
  });

  it('invite à agir tant que le journal est vide', () => {
    expect(el.querySelector('.panel')!.classList).toContain('open');
    expect(el.querySelector('.subtitle')!.textContent).toBe('0 entrées');
    expect(el.querySelector('.empty')!.textContent).toContain("Aucune activité pour l'instant.");
  });

  it('affiche chaque entrée du journal réseau, erreurs en évidence', async () => {
    monitor.record({
      strategy: 'long-polling',
      kind: 'request',
      label: 'GET /orders/updates',
      latencyMs: 42,
      status: '200',
    });
    monitor.record({strategy: 'sse', kind: 'error', label: 'erreur', latencyMs: null, status: 'error'});
    await fixture.whenStable();

    const rows = [...el.querySelectorAll('.row')];
    expect(el.querySelector('.subtitle')!.textContent).toBe('2 entrées');
    expect(rows[0].classList).toContain('error');
    expect(rows[0].querySelector('.strategy')!.textContent!.trim()).toBe('SSE');
    expect(rows[0].children[3].textContent).toBe('—');
    expect(rows[1].querySelector('.strategy')!.textContent!.trim()).toBe('Long poll.');
    expect(rows[1].children[3].textContent).toBe('42 ms');
  });

  it('demande sa fermeture au parent', () => {
    const closed = vi.fn();
    fixture.componentInstance.closeRequested.subscribe(closed);

    el.querySelector<HTMLButtonElement>('button[aria-label="Fermer le panneau"]')!.click();

    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('change le mode temps réel depuis le sélecteur', () => {
    const buttons = [...el.querySelectorAll<HTMLButtonElement>('app-mode-selector button')];
    expect(buttons.map((b) => b.textContent!.trim())).toEqual([
      'Polling',
      'Long polling',
      'SSE',
      'WebSocket',
      'Socket.IO',
    ]);
    expect(buttons[3].getAttribute('aria-pressed')).toBe('true');

    buttons[2].click();

    expect(realtime.setMode).toHaveBeenCalledWith('sse');
  });
});
