import { importProvidersFrom, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LucideAngularModule } from 'lucide-angular';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ICONS } from '../../core/icons';
import { PortalAuthService } from '../portal-auth.service';
import { PortalMe } from '../portal.models';
import { portalMe } from '../portal.testing';
import { PortalTheme } from '../portal-theme';
import { PortalProfilePage } from './profile';

describe('profil de l’adhérent', () => {
  let me: ReturnType<typeof signal<PortalMe | null>>;

  async function render(over: Partial<PortalMe> = {}) {
    me.set(portalMe({}, over));
    const fixture = TestBed.createComponent(PortalProfilePage);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  beforeEach(() => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }));
    me = signal<PortalMe | null>(null);
    TestBed.configureTestingModule({
      imports: [PortalProfilePage],
      providers: [
        importProvidersFrom(LucideAngularModule.pick(APP_ICONS)),
        { provide: PortalAuthService, useValue: { me, photoUrl: signal<string | null>(null), logout: vi.fn() } },
        { provide: PortalTheme, useValue: { dark: signal(false), toggle: vi.fn() } },
      ],
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('montre l’appareil enregistré, sa date et le changement encore possible', async () => {
    const el = await render();
    const block = el.querySelector('.device')!;
    expect(block.querySelector('h2')!.textContent).toBe('Mon appareil');
    expect(block.querySelector('.device-label')!.textContent).toBe('iPhone · Safari');
    expect(block.textContent).toContain('Enregistré le 10/11/2026');
    expect(block.querySelector('.changes')!.textContent).toContain('1 changement d’appareil possible');
  });

  it('changement utilisé : l’accueil devra autoriser le prochain appareil', async () => {
    const el = await render({ device: { label: 'PC Windows · Edge', since: '2026-11-12T09:00:00', changesLeft: 0 } });
    expect(el.querySelector('.device .changes')!.textContent).toContain('l’accueil du club devra l’autoriser');
  });

  it('sans appareil enregistré, pas de bloc', async () => {
    const el = await render({ device: null });
    expect(el.querySelector('.device')).toBeNull();
  });
});
