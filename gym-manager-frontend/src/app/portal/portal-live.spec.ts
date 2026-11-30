import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../core/api.service';
import { SiteDataService } from '../site/site-data';
import { PortalAuthService } from './portal-auth.service';
import { portalMe } from './portal.testing';

/** Stand-in for the browser's EventSource, driven by the spec. */
class FakeSource {
  static CLOSED = 2;
  static last: FakeSource | null = null;
  static opened = 0;
  readyState = 1;
  closed = false;
  onerror: (() => void) | null = null;
  private listeners: Record<string, ((e: MessageEvent<string>) => void)[]> = {};
  constructor(readonly url: string) {
    FakeSource.last = this;
    FakeSource.opened++;
  }
  addEventListener(name: string, fn: (e: MessageEvent<string>) => void) {
    (this.listeners[name] ??= []).push(fn);
  }
  emit(name: string, data = '') {
    this.listeners[name]?.forEach((fn) => fn({ data } as MessageEvent<string>));
  }
  close() {
    this.closed = true;
    this.readyState = FakeSource.CLOSED;
  }
}

describe('espace adhérent en direct', () => {
  let api: { get: ReturnType<typeof vi.fn> };
  let portal: PortalAuthService;

  beforeEach(() => {
    FakeSource.last = null;
    FakeSource.opened = 0;
    vi.stubGlobal('EventSource', FakeSource);
    api = { get: vi.fn().mockResolvedValue(portalMe({ balance: 0 })) };
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: api },
        { provide: Router, useValue: { navigateByUrl: vi.fn() } },
        { provide: SiteDataService, useValue: { load: vi.fn().mockResolvedValue({}) } },
      ],
    });
    portal = TestBed.inject(PortalAuthService);
  });

  afterEach(() => vi.unstubAllGlobals());

  function signIn(over = {}) {
    portal.me.set(portalMe({}, over));
    TestBed.tick();
  }

  it('connecté : le flux s’ouvre ; déconnecté : il se ferme', () => {
    signIn();
    expect(FakeSource.last!.url).toBe('/api/portal/events');
    portal.clear();
    TestBed.tick();
    expect(FakeSource.last!.closed).toBe(true);
  });

  it('pas de flux tant que le mot de passe n’est pas choisi', () => {
    signIn({ mustChangePassword: true });
    expect(FakeSource.last).toBeNull();
  });

  it('une nouvelle version recharge la session et prévient les pages ; la même version ne fait rien', async () => {
    signIn();
    const source = FakeSource.last!;
    source.emit('portal', 'v1');
    await Promise.resolve();
    expect(api.get).not.toHaveBeenCalled();
    expect(portal.changes()).toBe(0);

    source.emit('portal', 'v2');
    await vi.waitFor(() => expect(portal.changes()).toBe(1));
    expect(api.get).toHaveBeenCalledWith('/portal/me');
    expect(portal.me()!.member.balance).toBe(0);

    source.emit('portal', 'v2');
    await Promise.resolve();
    expect(portal.changes()).toBe(1);
  });

  it('session fermée par le club : le flux se ferme et la session est revérifiée', async () => {
    signIn();
    const source = FakeSource.last!;
    source.emit('ended');
    expect(source.closed).toBe(true);
    await vi.waitFor(() => expect(api.get).toHaveBeenCalledWith('/portal/me'));
  });
});
