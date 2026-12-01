/**
 * Doublure d'un socket Socket.IO pour les tests unitaires : enregistre les
 * abonnements et les émissions, et permet de simuler ce que pousse le serveur.
 *
 * Usage dans un spec :
 *   vi.mock('socket.io-client', () => ({io: () => FakeSocket.create()}));
 */
type Handler = (...args: any[]) => void;
type Ack = (err: Error | null, response?: unknown) => void;

export class FakeSocket {
  static instances: FakeSocket[] = [];

  static create(): FakeSocket {
    const socket = new FakeSocket();
    FakeSocket.instances.push(socket);
    return socket;
  }

  static reset(): void {
    FakeSocket.instances = [];
  }

  static last(): FakeSocket {
    const socket = FakeSocket.instances.at(-1);
    if (!socket) throw new Error('Aucun socket créé');
    return socket;
  }

  connected = false;
  closed = false;
  connectCalls = 0;
  readonly emitted: {event: string; payload: unknown; ack?: Ack}[] = [];
  private readonly handlers = new Map<string, Handler[]>();

  on(event: string, handler: Handler): this {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
    return this;
  }

  emit(event: string, payload?: unknown, ack?: Ack): this {
    this.emitted.push({event, payload, ack});
    return this;
  }

  timeout(_ms: number): {emit: (event: string, payload: unknown, ack: Ack) => void} {
    return {emit: (event, payload, ack) => void this.emit(event, payload, ack)};
  }

  connect(): this {
    this.connectCalls++;
    return this;
  }

  close(): this {
    this.closed = true;
    this.connected = false;
    return this;
  }

  // --- Côté « serveur » ----------------------------------------------------

  /** Simule un événement poussé par le serveur (ou un événement de cycle de vie). */
  serverEmit(event: string, ...args: unknown[]): void {
    for (const handler of this.handlers.get(event) ?? []) handler(...args);
  }

  simulateConnect(): void {
    this.connected = true;
    this.serverEmit('connect');
  }

  simulateDisconnect(): void {
    this.connected = false;
    this.serverEmit('disconnect');
  }

  /** Dernière émission d'un événement donné. */
  lastEmitted(event: string) {
    return this.emitted.filter((e) => e.event === event).at(-1);
  }
}

/** Événements tels que diffusés par le backend (schémas de @resto/shared). */
export const events = {
  orderCreated: (eventId: number, orderId: string, tableNumber = 7, createdAt = new Date()) => ({
    eventId,
    orderId,
    tableNumber,
    waiterId: 'seed-waiter',
    items: [{menuItemId: 'steak', quantity: 2, constraints: []}],
    status: 'pending',
    createdAt: createdAt.toISOString(),
  }),
  orderStatusUpdated: (eventId: number, orderId: string, status: string, previousStatus = 'pending') => ({
    eventId,
    orderId,
    previousStatus,
    status,
    createdAt: new Date().toISOString(),
  }),
};
