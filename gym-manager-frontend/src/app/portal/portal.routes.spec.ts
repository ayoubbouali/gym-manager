import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PortalAuthService } from './portal-auth.service';
import { portalGuard, portalPasswordGuard } from './portal.routes';
import { portalMe } from './portal.testing';

describe('garde de l’espace adhérent', () => {
  let ensureLoaded: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    ensureLoaded = vi.fn();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: PortalAuthService, useValue: { ensureLoaded } }],
    });
  });

  const run = (guard: typeof portalGuard) =>
    TestBed.runInInjectionContext(() => guard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot)) as Promise<boolean | UrlTree>;
  const url = (r: boolean | UrlTree) => (r instanceof UrlTree ? TestBed.inject(Router).serializeUrl(r) : r);

  it('renvoie vers /connexion sans session adhérent (visiteur ou session du personnel)', async () => {
    ensureLoaded.mockResolvedValue(null);
    expect(url(await run(portalGuard))).toBe('/connexion');
    expect(url(await run(portalPasswordGuard))).toBe('/connexion');
  });

  it('impose le choix du mot de passe après une connexion avec le code provisoire', async () => {
    ensureLoaded.mockResolvedValue(portalMe({}, { mustChangePassword: true }));
    expect(url(await run(portalGuard))).toBe('/espace/mot-de-passe');
    expect(await run(portalPasswordGuard)).toBe(true);
  });

  it('laisse entrer un adhérent connecté', async () => {
    ensureLoaded.mockResolvedValue(portalMe());
    expect(await run(portalGuard)).toBe(true);
  });
});
