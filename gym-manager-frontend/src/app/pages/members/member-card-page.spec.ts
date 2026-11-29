import { importProvidersFrom, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ConfigService } from '../../core/config.service';
import { APP_ICONS } from '../../core/icons';
import { MemberCard, PortalAccess } from '../../core/models';
import { NotifyService } from '../../core/notify.service';
import { portalMe } from '../../portal/portal.testing';
import { MemberCardPage } from './member-card-page';

describe('fiche adhérent : appareil de l’espace adhérent', () => {
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let notify: Record<string, ReturnType<typeof vi.fn>>;

  const access = (over: Partial<PortalAccess> = {}): PortalAccess => ({
    status: 'ACTIVE', lastLoginAt: '2026-11-18T10:00:00',
    device: { label: 'iPhone · Safari', since: '2026-11-10T18:30:00', lastSeenAt: '2026-11-18T10:00:00' },
    pendingDevice: null, deviceChangesLeft: 0,
    ...over,
  });

  function card(portalAccess: PortalAccess): MemberCard {
    return {
      member: portalMe().member, activities: [], alertMessage: null, whatsappLink: null, subscriptions: [],
      renewalStart: '2027-02-08', portalAccess,
    };
  }

  async function render(portalAccess: PortalAccess) {
    api['memberCard'].mockResolvedValue(card(portalAccess));
    const fixture = TestBed.createComponent(MemberCardPage);
    fixture.componentRef.setInput('code', 'A007');
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    // the tooltips observe breakpoints: a full MediaQueryList, whatever another spec stubbed
    vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
    api = {
      members: vi.fn().mockResolvedValue([]),
      activities: vi.fn().mockResolvedValue([]),
      memberCard: vi.fn(),
      memberBusiness: vi.fn().mockResolvedValue([]),
      post: vi.fn().mockResolvedValue({}),
    };
    notify = { success: vi.fn(), error: vi.fn() };
    TestBed.configureTestingModule({
      imports: [MemberCardPage],
      providers: [
        provideRouter([]),
        importProvidersFrom(LucideAngularModule.pick(APP_ICONS)),
        { provide: ApiService, useValue: api },
        { provide: NotifyService, useValue: notify },
        { provide: AuthService, useValue: { can: () => true } },
        { provide: ConfigService, useValue: { pageSize: signal(20), currency: signal('DH'), config: signal(null) } },
      ],
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('montre l’appareil enregistré et le changement libre utilisé, sans bouton d’autorisation', async () => {
    const el = (await render(access())).nativeElement as HTMLElement;
    const device = el.querySelector('.portal-device')!;
    expect(device.textContent).toContain('iPhone · Safari');
    expect(device.textContent).toContain('changement libre utilisé');
    expect(el.querySelector('.portal-device.pending')).toBeNull();
  });

  it('montre la demande en attente et l’autorise d’un bouton', async () => {
    const f = await render(access({ pendingDevice: { label: 'Téléphone Android · Chrome', requestedAt: '2026-11-18T11:00:00' } }));
    const el = f.nativeElement as HTMLElement;
    const pending = el.querySelector('.portal-device.pending')!;
    expect(pending.textContent).toContain('Téléphone Android · Chrome');
    const button = pending.querySelector('button') as HTMLButtonElement;
    expect(button.textContent).toContain('Autoriser ce nouvel appareil');

    api['memberCard'].mockResolvedValue(card(access({ deviceChangesLeft: 1 })));
    button.click();
    await f.whenStable();
    f.detectChanges();
    expect(api['post']).toHaveBeenCalledWith('/members/7/portal-access/device-approval');
    expect(notify['success']).toHaveBeenCalled();
    expect(el.querySelector('.portal-device.pending')).toBeNull();
    expect(el.querySelector('.portal-device')!.textContent).toContain('1 changement libre restant');
  });
});
