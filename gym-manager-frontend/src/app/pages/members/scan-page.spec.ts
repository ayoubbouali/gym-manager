import { HttpErrorResponse } from '@angular/common/http';
import { importProvidersFrom } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { APP_ICONS } from '../../core/icons';
import { ScanPage } from './scan-page';
import { scannedMember } from './scan-verdict.testing';

describe('scan du QR code d’une carte de membre', () => {
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let members: boolean;

  async function render(token: string) {
    const fixture = TestBed.createComponent(ScanPage);
    fixture.componentRef.setInput('token', token);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    api = { scanMember: vi.fn() };
    members = true;
    TestBed.configureTestingModule({
      imports: [ScanPage],
      providers: [provideRouter([]), importProvidersFrom(LucideAngularModule.pick(APP_ICONS)), { provide: ApiService, useValue: api },
        { provide: AuthService, useValue: { can: (p: string) => p === 'MEMBER_CARD' || (p === 'MEMBERS' && members) } }],
    });
  });

  it('vérifie le jeton, affiche le verdict, puis « Suivant » ouvre la fiche', async () => {
    api['scanMember'].mockResolvedValue({ code: 'A007', member: scannedMember() });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const f = await render('jeton-1');
    const el = f.nativeElement as HTMLElement;
    expect(api['scanMember']).toHaveBeenCalledWith('jeton-1');
    expect(el.querySelector('app-scan-verdict.ok')).not.toBeNull();
    expect(navigate).not.toHaveBeenCalled();
    (el.querySelector('.sv-btn:not(.ghost)') as HTMLButtonElement).click();
    expect(navigate).toHaveBeenCalledWith(['/fiche', 'A007'], { replaceUrl: true });
  });

  it('QR expiré : message du serveur et bouton vers la liste des adhérents', async () => {
    api['scanMember'].mockRejectedValue(new HttpErrorResponse({
      status: 410, error: { message: 'QR code expiré : demandez à l’adhérent de le présenter à nouveau.', code: 'QR_EXPIRED' },
    }));
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    const el = (await render('vieux')).nativeElement as HTMLElement;
    expect(el.textContent).toContain('QR code expiré : demandez à l’adhérent de le présenter à nouveau.');
    expect(el.querySelector('a[href="/adherents"]')!.textContent).toContain('Liste des adhérents');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('sans le droit Adhérents, le bouton mène à la recherche de fiche', async () => {
    members = false;
    api['scanMember'].mockRejectedValue(new HttpErrorResponse({ status: 410, error: { message: 'QR code expiré', code: 'QR_EXPIRED' } }));
    const el = (await render('vieux')).nativeElement as HTMLElement;
    expect(el.querySelector('a[href="/adherents"]')).toBeNull();
    expect(el.querySelector('a[href="/fiche"]')!.textContent).toContain('Rechercher un adhérent');
  });

  it('sans réseau : message de connexion', async () => {
    api['scanMember'].mockRejectedValue(new HttpErrorResponse({ status: 0 }));
    const el = (await render('jeton')).nativeElement as HTMLElement;
    expect(el.textContent).toContain('vérifiez votre connexion');
  });
});
