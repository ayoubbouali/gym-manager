import { importProvidersFrom } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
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

  beforeEach(() => {
    portal = {
      login: vi.fn(),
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
    expect(portal['login']).toHaveBeenCalledWith('06 46 91 38 10', 'Code2345abcd');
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
});
