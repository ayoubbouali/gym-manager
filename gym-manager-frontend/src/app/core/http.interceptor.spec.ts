import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PortalAuthService } from '../portal/portal-auth.service';
import { portalMe } from '../portal/portal.testing';
import { AuthService } from './auth.service';
import { authInterceptor } from './http.interceptor';

describe('intercepteur HTTP de l’espace adhérent', () => {
  let portal: { me: ReturnType<typeof signal>; clear: ReturnType<typeof vi.fn> };
  let navigate: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    portal = { me: signal(portalMe()), clear: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: PortalAuthService, useValue: portal },
        { provide: AuthService, useValue: { clear: vi.fn(), refresh: vi.fn() } },
      ],
    });
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true) as unknown as ReturnType<typeof vi.fn>;
  });

  async function fail(url: string, status: number, code: string): Promise<void> {
    const call = firstValueFrom(TestBed.inject(HttpClient).get(url));
    TestBed.inject(HttpTestingController).expectOne(url).flush({ message: 'x', code }, { status, statusText: 'x' });
    await expect(call).rejects.toBeTruthy();
  }

  it('une session remplacée par une connexion ailleurs renvoie à la connexion avec la raison', async () => {
    await fail('/api/portal/me', 401, 'SESSION_REPLACED');
    expect(portal.clear).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/connexion?raison=autre-appareil');
  });

  it('même sans session chargée (rechargement de la page), la raison est donnée', async () => {
    portal.me.set(null);
    await fail('/api/portal/me', 401, 'SESSION_REPLACED');
    expect(navigate).toHaveBeenCalledWith('/connexion?raison=autre-appareil');
  });

  it('une session expirée renvoie à la connexion sans raison', async () => {
    await fail('/api/portal/subscriptions', 401, 'UNAUTHENTICATED');
    expect(navigate).toHaveBeenCalledWith('/connexion');
  });

  it('un refus d’appareil à la connexion est laissé à la page de connexion', async () => {
    await fail('/api/portal/login', 403, 'DEVICE_APPROVAL_REQUIRED');
    expect(navigate).not.toHaveBeenCalled();
  });
});
