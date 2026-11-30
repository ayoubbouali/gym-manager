import { importProvidersFrom, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatAmount } from '../../core/format';
import { APP_ICONS } from '../../core/icons';
import { MemberView } from '../../core/models';
import { PortalAuthService } from '../portal-auth.service';
import { PortalMe, ringProgress, ringTone } from '../portal.models';
import { portalMe } from '../portal.testing';
import { PortalHomePage } from './home';

describe('accueil de l’espace adhérent', () => {
  let me: ReturnType<typeof signal<PortalMe | null>>;
  let photoUrl: ReturnType<typeof signal<string | null>>;

  async function render(over: Partial<MemberView> = {}) {
    me.set(portalMe(over));
    const fixture = TestBed.createComponent(PortalHomePage);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  beforeEach(() => {
    // reduced motion: the counters show their value at once
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }));
    me = signal<PortalMe | null>(null);
    photoUrl = signal<string | null>(null);
    TestBed.configureTestingModule({
      imports: [PortalHomePage],
      providers: [
        provideRouter([]),
        importProvidersFrom(LucideAngularModule.pick(APP_ICONS)),
        {
          provide: PortalAuthService,
          useValue: {
            me,
            changes: signal(0),
            photoUrl,
            refresh: vi.fn().mockResolvedValue(undefined),
            site: vi.fn().mockResolvedValue({ sports: [], events: [] }),
            money: (v: number | null) => (v === null ? '—' : `${formatAmount(v)} DH`),
          },
        },
      ],
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('montre les jours restants, la date de fin, l’état, le reste à payer, le pack et les sports', async () => {
    const el = await render();
    expect(el.querySelector('.ring-center b')!.textContent!.trim()).toBe('82');
    expect(el.querySelector('.end')!.textContent).toContain('08/02/2027');
    expect(el.querySelector('.state')!.textContent).toContain('À jour');
    expect(el.querySelector('.big.due')!.textContent).toContain('200,00 DH');
    expect(el.textContent).toContain('Aérobic - Trimestriel');
    expect([...el.querySelectorAll('.p-sport')].map((s) => s.textContent!.trim())).toEqual(['Aérobic']);
    expect(el.querySelector('a[href^="https://wa.me/"]')!.textContent).toContain('Renouveler');
    expect(el.querySelector('.ring-card')!.classList).toContain('tone-ok');
  });

  it('bientôt expiré : anneau orange', async () => {
    const el = await render({ state: 'SOON', situation: 'SOON', remainingDays: 3 });
    expect(el.querySelector('.ring-card')!.classList).toContain('tone-soon');
    expect(el.querySelector('.ring-center')!.textContent).toContain('jours restants');
  });

  it('un abonnement expiré affiche 0 jour, la date de fin passée et l’état rouge', async () => {
    const el = await render({ state: 'EXPIRED', situation: 'EXPIRED', remainingDays: -5, endDate: '2026-11-13', balance: 0 });
    expect(el.querySelector('.ring-card')!.classList).toContain('tone-ko');
    expect(el.querySelector('.ring-center b')!.textContent!.trim()).toBe('0');
    expect(el.querySelector('.end')!.textContent).toContain('Terminé le');
    expect(el.textContent).toContain('depuis 5 jours');
    expect(el.querySelector('.state')!.textContent).toContain('Expiré');
  });

  it('sans abonnement : aucun jour, anneau neutre', async () => {
    const el = await render({ state: 'NONE', situation: 'NONE', remainingDays: null, endDate: null, periodStart: null, pack: null, price: null, balance: 0 });
    expect(el.querySelector('.ring-card')!.classList).toContain('tone-none');
    expect(el.textContent).toContain('Aucun abonnement en cours.');
  });
  it('affiche la photo de l’adhérent quand il en a une, ses initiales sinon, avec un lien vers le profil', async () => {
    let el = await render();
    expect(el.querySelector('.me img')).toBeNull();
    expect(el.querySelector('.me .initials')!.textContent).toBe('SB');
    expect(el.querySelector('.me')!.getAttribute('href')).toBe('/espace/profil');

    photoUrl.set('/api/portal/photo?v=1');
    el = await render();
    expect(el.querySelector('.me img')!.getAttribute('src')).toBe('/api/portal/photo?v=1');
    expect(el.querySelector('.me .initials')).toBeNull();
  });
});

describe('anneau des jours restants', () => {
  it('couleur par état', () => {
    expect(ringTone('UP_TO_DATE')).toBe('ok');
    expect(ringTone('SOON')).toBe('soon');
    expect(ringTone('EXPIRED')).toBe('ko');
    expect(ringTone('UNPAID')).toBe('ko');
    expect(ringTone('NONE')).toBe('none');
  });

  it('gradué sur la période en cours', () => {
    expect(ringProgress({ periodStart: '2026-11-01', endDate: '2026-12-01', remainingDays: 15 })).toBe(0.5);
    expect(ringProgress({ periodStart: '2026-11-01', endDate: '2026-12-01', remainingDays: 0 })).toBe(0);
    expect(ringProgress({ periodStart: null, endDate: null, remainingDays: null })).toBe(0);
    // renewals paid in advance: never more than a full ring
    expect(ringProgress({ periodStart: '2026-11-01', endDate: '2026-12-01', remainingDays: 90 })).toBe(1);
  });

});
