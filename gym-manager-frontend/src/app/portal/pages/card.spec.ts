import { importProvidersFrom, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LucideAngularModule } from 'lucide-angular';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ICONS } from '../../core/icons';
import { MemberView } from '../../core/models';
import { PortalAuthService } from '../portal-auth.service';
import { PortalMe } from '../portal.models';
import { portalMe } from '../portal.testing';
import { PortalCardPage, QR_IMAGE, scanUrl } from './card';

describe('carte de membre', () => {
  let me: ReturnType<typeof signal<PortalMe | null>>;
  let qr: ReturnType<typeof vi.fn>;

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
    let n = 0;
    qr = vi.fn().mockImplementation(async () => ({ token: `jeton${++n}`, renewIn: 5000, validFor: 10000 }));
    // a window without focus at load must not keep the QR code hidden
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    TestBed.configureTestingModule({
      imports: [PortalCardPage],
      providers: [
        importProvidersFrom(LucideAngularModule.pick(APP_ICONS)),
        {
          provide: PortalAuthService,
          useValue: {
            me,
            changes: signal(0),
            photoUrl: signal<string | null>(null),
            site: vi.fn().mockResolvedValue({ club: { name: 'Club Test', hasLogo: true, logoVersion: 3 } }),
            qr,
          },
        },
        { provide: QR_IMAGE, useValue: async (text: string) => `data:${text}` },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** Lets the pending token request and image settle, then renders. */
  async function settle(fixture: Awaited<ReturnType<typeof render>>['fixture']) {
    for (let i = 0; i < 5; i++) await Promise.resolve();
    fixture.detectChanges();
  }

  async function flip() {
    const r = await render();
    vi.useFakeTimers();
    (r.el.querySelector('.pass') as HTMLButtonElement).click();
    r.fixture.detectChanges();
    await settle(r.fixture);
    return r;
  }

  const qrSrc = (el: HTMLElement) => el.querySelector('.back .qr')?.getAttribute('src') ?? null;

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

  it('le QR mène à la page de scan du club avec le jeton', () => {
    expect(scanUrl('https://club.example', 'aB-_9')).toBe('https://club.example/scan/aB-_9');
  });

  it('le recto n’a plus de QR code mais invite à toucher la carte ; aucun jeton n’est demandé', async () => {
    const { el } = await render();
    expect(el.querySelector('.front img.qr-mini, .front .qr')).toBeNull();
    expect(el.querySelector('.front .qr-hint')!.textContent).toContain('Touchez pour afficher le QR code');
    expect(qr).not.toHaveBeenCalled();
    expect(qrSrc(el)).toBeNull();
  });

  it('retournée, la carte montre un QR renouvelé toutes les 5 s, avec un anneau qui repart', async () => {
    const { fixture, el } = await flip();
    expect(qrSrc(el)).toBe(`data:${location.origin}/scan/jeton1`);
    const ring = el.querySelector('.countdown');
    expect(ring).not.toBeNull();
    expect((ring as SVGElement).style.getPropertyValue('--period')).toBe('5000ms');
    expect((ring as SVGElement).style.getPropertyValue('--start')).toBe('0ms');

    vi.advanceTimersByTime(5000);
    await settle(fixture);
    expect(qr).toHaveBeenCalledTimes(2);
    expect(qrSrc(el)).toBe(`data:${location.origin}/scan/jeton2`);
    expect(el.querySelector('.countdown')).not.toBe(ring);

    // turned back to the front: no more tokens
    (el.querySelector('.pass') as HTMLButtonElement).click();
    fixture.detectChanges();
    vi.advanceTimersByTime(20000);
    await settle(fixture);
    expect(qr).toHaveBeenCalledTimes(2);
    expect(qrSrc(el)).toBeNull();
  });

  it('masque le QR et cesse de demander des jetons quand la page passe en arrière-plan, puis reprend', async () => {
    const { fixture, el } = await flip();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    fixture.detectChanges();
    expect(qrSrc(el)).toBeNull();
    expect(el.querySelector('.qr-masked.hidden-page')!.textContent).toContain('QR code masqué');
    vi.advanceTimersByTime(20000);
    await settle(fixture);
    expect(qr).toHaveBeenCalledTimes(1);

    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    fixture.detectChanges();
    await settle(fixture);
    expect(qr).toHaveBeenCalledTimes(2);
    expect(qrSrc(el)).toBe(`data:${location.origin}/scan/jeton2`);
  });

  it('masque le QR quand la fenêtre perd le focus (autre fenêtre, partage d’écran)', async () => {
    const { fixture, el } = await flip();
    window.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(qrSrc(el)).toBeNull();
    expect(el.querySelector('.qr-masked.hidden-page')).not.toBeNull();
    vi.advanceTimersByTime(10000);
    await settle(fixture);
    expect(qr).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    await settle(fixture);
    expect(qrSrc(el)).toBe(`data:${location.origin}/scan/jeton2`);
  });

  it('un toucher dans la page fait revenir le QR même si la fenêtre ne reçoit pas l’événement focus', async () => {
    const { fixture, el } = await flip();
    window.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(qrSrc(el)).toBeNull();
    document.dispatchEvent(new Event('pointerdown'));
    fixture.detectChanges();
    await settle(fixture);
    expect(qrSrc(el)).toBe(`data:${location.origin}/scan/jeton2`);
  });

  it('le renouvellement suit la fin de période du serveur (renewIn), l’anneau part d’autant', async () => {
    qr.mockResolvedValueOnce({ token: 'tardif', renewIn: 1200, validFor: 6200 });
    const { fixture, el } = await flip();
    expect(qrSrc(el)).toBe(`data:${location.origin}/scan/tardif`);
    expect((el.querySelector('.countdown') as SVGElement).style.getPropertyValue('--start')).toBe('-3800ms');
    vi.advanceTimersByTime(1199);
    await settle(fixture);
    expect(qr).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    await settle(fixture);
    expect(qr).toHaveBeenCalledTimes(2);
    expect(qrSrc(el)).toBe(`data:${location.origin}/scan/jeton1`);
  });

  it('sans réseau, le QR est masqué avec un message de connexion, et un nouvel essai a lieu à la période suivante', async () => {
    const { fixture, el } = await flip();
    qr.mockRejectedValueOnce(new Error('offline'));
    vi.advanceTimersByTime(5000);
    await settle(fixture);
    expect(qrSrc(el)).toBeNull();
    expect(el.querySelector('.qr-masked.offline')!.textContent).toContain('QR code indisponible : vérifiez votre connexion.');

    vi.advanceTimersByTime(5000);
    await settle(fixture);
    expect(qr).toHaveBeenCalledTimes(3);
    expect(el.querySelector('.qr-masked.offline')).toBeNull();
    expect(qrSrc(el)).toMatch(/\/scan\/jeton\d$/);
  });

  it('un QR non remplacé à temps (réseau lent) n’est plus affiché quand le serveur cesse de l’accepter (validFor)', async () => {
    const { fixture, el } = await flip();
    qr.mockReturnValueOnce(new Promise(() => undefined));
    vi.advanceTimersByTime(5000);
    await settle(fixture);
    expect(qrSrc(el)).toBe(`data:${location.origin}/scan/jeton1`);
    vi.advanceTimersByTime(4999);
    fixture.detectChanges();
    expect(qrSrc(el)).toBe(`data:${location.origin}/scan/jeton1`);
    vi.advanceTimersByTime(1);
    fixture.detectChanges();
    expect(qrSrc(el)).toBeNull();
  });
});
