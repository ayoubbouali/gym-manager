import { importProvidersFrom } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ICONS } from '../../core/icons';
import { PortalAuthService } from '../portal-auth.service';
import { portalMe } from '../portal.testing';
import { PortalLoginPage } from './login';

describe('connexion adhérent', () => {
  let portal: Record<string, ReturnType<typeof vi.fn>>;

  async function render() {
    const fixture = TestBed.createComponent(PortalLoginPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  async function submit(fixture: Awaited<ReturnType<typeof render>>, phone: string, password: string) {
    const el = fixture.nativeElement as HTMLElement;
    const [tel, pw] = [...el.querySelectorAll('input')] as HTMLInputElement[];
    tel.value = phone;
    tel.dispatchEvent(new Event('input'));
    pw.value = password;
    pw.dispatchEvent(new Event('input'));
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    return el;
  }

  function withQuery(raison: string) {
    TestBed.overrideProvider(ActivatedRoute, { useValue: { snapshot: { queryParamMap: convertToParamMap({ raison }) } } });
  }

  beforeEach(() => {
    portal = {
      login: vi.fn(),
      phoneCountries: vi.fn().mockResolvedValue([
        { code: 'FR', label: 'France', dialCode: '33', example: '06 12 34 56 78', primary: true },
        { code: 'MA', label: 'Maroc', dialCode: '212', example: '06 12 34 56 78', primary: true },
      ]),
      ensureLoaded: vi.fn().mockResolvedValue(null),
      site: vi.fn().mockResolvedValue({ club: { name: 'Club Test', hasLogo: false } }),
    };
    TestBed.configureTestingModule({
      imports: [PortalLoginPage],
      providers: [provideRouter([]), importProvidersFrom(LucideAngularModule.pick(APP_ICONS)), { provide: PortalAuthService, useValue: portal }],
    });
  });

  it('se connecte avec le téléphone et le code, puis demande le choix du mot de passe', async () => {
    portal['login'].mockResolvedValue(portalMe({}, { mustChangePassword: true }));
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const f = await render();
    await submit(f, ' 06 46 91 38 10 ', 'Code2345abcd');
    expect(portal['login']).toHaveBeenCalledWith('06 46 91 38 10', 'MA', 'Code2345abcd');
    expect(String(navigate.mock.calls.at(-1)![0])).toBe('/espace/mot-de-passe');
  });

  it('ouvre l’accueil quand le mot de passe est déjà choisi', async () => {
    portal['login'].mockResolvedValue(portalMe());
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await submit(await render(), '0646913810', 'Adherent2026');
    expect(String(navigate.mock.calls.at(-1)![0])).toBe('/espace');
  });

  it('affiche le message du serveur (identifiants faux, trop de tentatives)', async () => {
    portal['login'].mockRejectedValue(new HttpErrorResponse({
      status: 429, error: { message: 'Trop de tentatives, réessayez dans quelques minutes.', code: 'TOO_MANY_ATTEMPTS' },
    }));
    const el = await submit(await render(), '0646913810', 'faux');
    expect(el.querySelector('[role=alert]')!.textContent).toContain('Trop de tentatives');
  });

  it('refuse un formulaire incomplet sans appeler le serveur', async () => {
    const el = await submit(await render(), '', '');
    expect(portal['login']).not.toHaveBeenCalled();
    expect(el.querySelector('[role=alert]')!.textContent).toContain('numéro de téléphone');
  });

  it('un adhérent déjà connecté va directement à son espace', async () => {
    portal['ensureLoaded'].mockResolvedValue(portalMe());
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await render();
    expect(String(navigate.mock.calls.at(-1)![0])).toBe('/espace');
  });

  it('le logo ramène au site du club', async () => {
    const el = (await render()).nativeElement as HTMLElement;
    const link = el.querySelector('.p-auth-logo-link') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/');
    expect(link.getAttribute('aria-label')).toBe('Retour au site du club');
  });

  it('le Maroc est le pays par défaut, en tête de liste, et le pays choisi part avec la connexion', async () => {
    portal['login'].mockResolvedValue(portalMe());
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const f = await render();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.p-phone-country .fi-ma')).not.toBeNull();
    expect(el.querySelector('.p-phone-dial')!.textContent).toBe('+212');

    (el.querySelector('.p-phone-country') as HTMLButtonElement).click();
    f.detectChanges();
    const names = [...el.querySelectorAll('.p-phone-name')].map((n) => n.textContent);
    expect(names).toEqual(['Maroc', 'France']);

    const search = el.querySelector('.p-phone-search input') as HTMLInputElement;
    search.value = '+33';
    search.dispatchEvent(new Event('input'));
    f.detectChanges();
    expect([...el.querySelectorAll('.p-phone-name')].map((n) => n.textContent)).toEqual(['France']);
    (el.querySelector('.p-phone-opt') as HTMLButtonElement).click();
    f.detectChanges();
    expect(el.querySelector('.p-phone-panel')).toBeNull();
    expect(el.querySelector('.p-phone-dial')!.textContent).toBe('+33');

    await submit(f, '06 12 34 56 78', 'Code2345abcd');
    expect(portal['login']).toHaveBeenCalledWith('06 12 34 56 78', 'FR', 'Code2345abcd');
  });

  it('explique la déconnexion quand le compte s’est connecté sur un autre appareil', async () => {
    withQuery('autre-appareil');
    const el = (await render()).nativeElement as HTMLElement;
    expect(el.querySelector('.p-notice')!.textContent).toContain('votre compte est maintenant utilisé sur un autre appareil');
  });

  it('sans raison, aucun bandeau', async () => {
    const el = (await render()).nativeElement as HTMLElement;
    expect(el.querySelector('.p-notice')).toBeNull();
  });

  it('un appareil à autoriser affiche un écran dédié avec le message du serveur, puis permet de revenir', async () => {
    portal['login'].mockRejectedValue(new HttpErrorResponse({
      status: 403, error: { message: 'Demandez à l’accueil du club d’autoriser celui-ci.', code: 'DEVICE_APPROVAL_REQUIRED' },
    }));
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const f = await render();
    const el = await submit(f, '0646913810', 'Adherent2026');
    expect(navigate).not.toHaveBeenCalled();
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('#device-title')!.textContent).toBe('Nouvel appareil');
    expect(el.querySelector('[role=alert]')!.textContent).toContain('autoriser celui-ci');

    (el.querySelector('.device-refused button') as HTMLButtonElement).click();
    f.detectChanges();
    expect(el.querySelector('form')).not.toBeNull();
  });
});
