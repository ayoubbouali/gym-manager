import { importProvidersFrom, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LucideAngularModule } from 'lucide-angular';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ICONS } from '../../core/icons';
import { MemberView } from '../../core/models';
import { PortalAuthService } from '../portal-auth.service';
import { PortalMe } from '../portal.models';
import { portalMe } from '../portal.testing';
import { PortalCardPage, cardUrl } from './card';

describe('carte de membre', () => {
  let me: ReturnType<typeof signal<PortalMe | null>>;

  async function render(over: Partial<MemberView> = {}) {
    me.set(portalMe(over));
    const fixture = TestBed.createComponent(PortalCardPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }));
    me = signal<PortalMe | null>(null);
    TestBed.configureTestingModule({
      imports: [PortalCardPage],
      providers: [
        importProvidersFrom(LucideAngularModule.pick(APP_ICONS)),
        {
          provide: PortalAuthService,
          useValue: {
            me,
            photoUrl: signal<string | null>(null),
            site: vi.fn().mockResolvedValue({ club: { name: 'Club Test', hasLogo: true, logoVersion: 3 } }),
          },
        },
      ],
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('porte le logo du club, l’état, le nom, le code et les dates', async () => {
    const { el } = await render();
    expect(el.querySelector('.front .logo')!.getAttribute('src')).toBe('/api/public/logo?v=3');
    expect(el.querySelector('.back-logo')!.getAttribute('src')).toBe('/api/public/logo?v=3');
    expect(el.querySelector('.state')!.textContent).toContain('À jour');
    expect(el.querySelector('.state')!.classList).toContain('tone-ok');
    expect(el.querySelector('.name')!.textContent).toBe('Sara Bennani');
    expect(el.querySelector('.front .code')!.textContent).toBe('A007');
    expect(el.querySelector('.dates')!.textContent).toContain('08/05/2026');
    expect(el.querySelector('.dates')!.textContent).toContain('08/02/2027');
  });

  it('montre un état expiré en rouge', async () => {
    const { el } = await render({ state: 'EXPIRED' });
    expect(el.querySelector('.state')!.textContent).toContain('Expiré');
    expect(el.querySelector('.state')!.classList).toContain('tone-ko');
  });

  it('se retourne au toucher', async () => {
    const { fixture, el } = await render();
    const pass = el.querySelector('.pass') as HTMLButtonElement;
    pass.click();
    fixture.detectChanges();
    expect(pass.classList).toContain('flipped');
  });

  it('le QR mène à la fiche de l’adhérent', () => {
    expect(cardUrl('https://club.example', 'A007')).toBe('https://club.example/fiche/A007');
  });
});
