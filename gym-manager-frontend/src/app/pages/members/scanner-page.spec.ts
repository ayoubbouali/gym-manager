import { HttpErrorResponse } from '@angular/common/http';
import { importProvidersFrom } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../../core/api.service';
import { APP_ICONS } from '../../core/icons';
import { MemberView } from '../../core/models';
import { scannedMember } from './scan-verdict.testing';
import { CAMERA, Camera, GRANTED_MS, NOT_A_CARD, NO_CAMERA, QR_READER, READER_FAILED, REFUSED_MS, ScannerPage, cameraProblem, tokenFromQr } from './scanner-page';

const ORIGIN = 'https://club.example';

describe('lecture d’un QR code de carte', () => {
  it('accepte une adresse de la même origine en /scan/<jeton>', () => {
    expect(tokenFromQr(`${ORIGIN}/scan/abc-_1`, ORIGIN)).toBe('abc-_1');
    expect(tokenFromQr(`${ORIGIN}/scan/a%2Bb/`, ORIGIN)).toBe('a+b');
  });

  it('refuse un autre site, un autre chemin ou du texte', () => {
    expect(tokenFromQr('https://autre.example/scan/abc', ORIGIN)).toBeNull();
    expect(tokenFromQr(`${ORIGIN}/fiche/A007`, ORIGIN)).toBeNull();
    expect(tokenFromQr(`${ORIGIN}/scan/`, ORIGIN)).toBeNull();
    expect(tokenFromQr(`${ORIGIN}/scan/a/b`, ORIGIN)).toBeNull();
    expect(tokenFromQr('bonjour', ORIGIN)).toBeNull();
  });

  it('explique chaque erreur de caméra', () => {
    const err = (name: string) => Object.assign(new Error(name), { name });
    expect(cameraProblem(err('NotAllowedError'), true)).toContain('autorisez la caméra');
    expect(cameraProblem(err('NotFoundError'), true)).toBe(NO_CAMERA);
    expect(cameraProblem(null, true)).toBe(NO_CAMERA);
    expect(cameraProblem(err('NotReadableError'), true)).toContain('autre application');
    expect(cameraProblem(null, false)).toContain('https');
  });
});

describe('scanner intégré', () => {
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let camera: Camera;
  let getUserMedia: ReturnType<typeof vi.fn>;
  let stopTrack: ReturnType<typeof vi.fn>;
  /** What the decoder reads in the next frames. */
  let seen: string | null;
  let origin: string;
  let loadReader: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    origin = document.location.origin;
    seen = null;
    stopTrack = vi.fn();
    const stream = { getTracks: () => [{ stop: stopTrack }], getVideoTracks: () => [{ getSettings: () => ({ deviceId: 'arriere' }) }] };
    getUserMedia = vi.fn().mockResolvedValue(stream);
    camera = {
      secure: true,
      media: {
        getUserMedia,
        enumerateDevices: vi.fn().mockResolvedValue([
          { kind: 'videoinput', deviceId: 'arriere' },
          { kind: 'videoinput', deviceId: 'avant' },
          { kind: 'audioinput', deviceId: 'micro' },
        ]),
      } as unknown as Camera['media'],
    };
    api = { scanMember: vi.fn() };
    loadReader = vi.fn().mockResolvedValue(() => seen);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    TestBed.configureTestingModule({
      imports: [ScannerPage],
      providers: [
        provideRouter([]),
        importProvidersFrom(LucideAngularModule.pick(APP_ICONS)),
        { provide: ApiService, useValue: api },
        { provide: CAMERA, useFactory: () => camera },
        { provide: QR_READER, useFactory: () => loadReader },
      ],
    });
  });

  afterEach(() => {
    delete (navigator as unknown as Record<string, unknown>)['vibrate'];
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function render() {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(ScannerPage);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  async function frames(fixture: Awaited<ReturnType<typeof render>>['fixture'], ms = 200) {
    await vi.advanceTimersByTimeAsync(ms);
    fixture.detectChanges();
  }

  it('ouvre la caméra arrière ; carte valide : verdict vert avec l’adhérent, puis la lecture reprend', async () => {
    api['scanMember'].mockResolvedValue({ code: 'A007', member: scannedMember() });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    const { fixture, el } = await render();
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    seen = `${origin}/scan/jeton-1`;
    await frames(fixture);
    expect(api['scanMember']).toHaveBeenCalledWith('jeton-1');
    expect(el.querySelector('app-scan-verdict.ok .sv-name')!.textContent).toContain('Lina');
    expect(vibrate).toHaveBeenCalledWith(80);
    expect(navigate).not.toHaveBeenCalled();
    // no new reading while the verdict is on screen
    await frames(fixture, 1000);
    expect(api['scanMember']).toHaveBeenCalledTimes(1);
    await frames(fixture, GRANTED_MS);
    expect(el.querySelector('app-scan-verdict')).toBeNull();
    // the same QR code still held up is not read again right away
    expect(api['scanMember']).toHaveBeenCalledTimes(1);
  });

  it('adhérent expiré : verdict rouge, qui reste plus longtemps', async () => {
    api['scanMember'].mockResolvedValue({ code: 'A007', member: scannedMember({ state: 'EXPIRED', remainingDays: -3 }) });
    const { fixture, el } = await render();
    seen = `${origin}/scan/jeton-1`;
    await frames(fixture);
    expect(el.querySelector('app-scan-verdict.ko .sv-reason')!.textContent).toContain('Abonnement expiré');
    await frames(fixture, GRANTED_MS);
    expect(el.querySelector('app-scan-verdict')).not.toBeNull();
    seen = null;
    await frames(fixture, REFUSED_MS - GRANTED_MS);
    expect(el.querySelector('app-scan-verdict')).toBeNull();
  });

  it('« Fiche » ouvre la fiche de l’adhérent', async () => {
    api['scanMember'].mockResolvedValue({ code: 'A007', member: scannedMember() });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const { fixture, el } = await render();
    seen = `${origin}/scan/jeton-1`;
    await frames(fixture);
    (el.querySelector('.sv-btn.ghost') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(navigate).toHaveBeenCalledWith(['/fiche', 'A007']);
    expect(el.querySelector('app-scan-verdict')).toBeNull();
  });

  it('QR expiré : verdict rouge avec le message du serveur, « Suivant » reprend la lecture', async () => {
    api['scanMember'].mockRejectedValue(new HttpErrorResponse({
      status: 410, error: { message: 'QR code expiré : demandez à l’adhérent de le présenter à nouveau.', code: 'QR_EXPIRED' },
    }));
    const { fixture, el } = await render();
    seen = `${origin}/scan/vieux`;
    await frames(fixture);
    expect(el.querySelector('app-scan-verdict.ko')!.textContent).toContain('QR code expiré');
    (el.querySelector('.sv-btn:not(.ghost)') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('app-scan-verdict')).toBeNull();
    // same content ignored 3 s, another one read right away
    await frames(fixture, 1000);
    expect(api['scanMember']).toHaveBeenCalledTimes(1);
    api['scanMember'].mockResolvedValue({ code: 'B001', member: scannedMember({ code: 'B001' }) });
    seen = `${origin}/scan/neuf`;
    await frames(fixture);
    expect(api['scanMember']).toHaveBeenLastCalledWith('neuf');
    expect(el.querySelector('app-scan-verdict.ok')).not.toBeNull();
  });

  it('autre QR code : verdict rouge, sans appel au serveur', async () => {
    const { fixture, el } = await render();
    seen = 'https://autre.example/promo';
    await frames(fixture);
    expect(el.querySelector('app-scan-verdict.ko')!.textContent).toContain(NOT_A_CARD);
    expect(api['scanMember']).not.toHaveBeenCalled();
  });

  it('erreur réseau : simple message, pas de verdict', async () => {
    api['scanMember'].mockRejectedValue(new HttpErrorResponse({ status: 0 }));
    const { fixture, el } = await render();
    seen = `${origin}/scan/jeton-1`;
    await frames(fixture);
    expect(el.querySelector('app-scan-verdict')).toBeNull();
    expect(el.querySelector('.notice.error')!.textContent).toContain('vérifiez votre connexion');
  });

  it('carte reconnue pendant le passage en arrière-plan : le verdict s’affiche quand même', async () => {
    let answer!: (v: { code: string; member: MemberView }) => void;
    api['scanMember'].mockReturnValue(new Promise((r) => (answer = r)));
    const { fixture, el } = await render();
    seen = `${origin}/scan/jeton-1`;
    await frames(fixture);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    answer({ code: 'A007', member: scannedMember() });
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(el.querySelector('app-scan-verdict.ok')).not.toBeNull();
  });

  it('lecteur non chargé (réseau) : message de connexion et caméra éteinte', async () => {
    loadReader.mockRejectedValue(new Error('chunk'));
    const { el } = await render();
    expect(el.textContent).toContain(READER_FAILED);
    expect(stopTrack).toHaveBeenCalled();
  });

  it('« Réessayer » revient à la caméra arrière par défaut', async () => {
    const { fixture, el } = await render();
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('gone'), { name: 'OverconstrainedError' }));
    (el.querySelector('.switch') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(el.textContent).toContain(NO_CAMERA);
    (el.querySelector('.empty-state button') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(0);
    expect(getUserMedia).toHaveBeenLastCalledWith({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    fixture.destroy();
  });

  it('permission refusée : message pour autoriser la caméra', async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
    const { el } = await render();
    expect(el.textContent).toContain('autorisez la caméra');
    expect(el.querySelector('.viewport')!.hasAttribute('hidden')).toBe(true);
  });

  it('pas de caméra : message clair', async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error('none'), { name: 'NotFoundError' }));
    expect((await render()).el.textContent).toContain(NO_CAMERA);
  });

  it('navigateur sans accès caméra : message clair', async () => {
    camera.media = null;
    expect((await render()).el.textContent).toContain(NO_CAMERA);
  });

  it('page non sécurisée : explique qu’il faut https', async () => {
    camera = { secure: false, media: null };
    const { el } = await render();
    expect(el.textContent).toContain('https');
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('change de caméra quand il y en a plusieurs', async () => {
    const { fixture, el } = await render();
    const button = el.querySelector('.switch') as HTMLButtonElement;
    expect(button).not.toBeNull();
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(getUserMedia).toHaveBeenLastCalledWith({ video: { deviceId: { exact: 'avant' } }, audio: false });
    expect(stopTrack).toHaveBeenCalled();
    fixture.destroy();
  });

  it('éteint la caméra en quittant la page et en arrière-plan, la rallume au retour', async () => {
    const { fixture } = await render();
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(stopTrack).toHaveBeenCalledTimes(1);
    hidden.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    fixture.destroy();
    expect(stopTrack).toHaveBeenCalledTimes(2);
  });
});
