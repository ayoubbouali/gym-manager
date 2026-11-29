import { importProvidersFrom } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LucideAngularModule } from 'lucide-angular';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_ICONS } from '../../core/icons';
import { MemberView } from '../../core/models';
import { ScanVerdict, scanVerdict } from './scan-verdict';

export function scannedMember(over: Partial<MemberView> = {}): MemberView {
  return {
    id: 7, code: 'A007', lastName: 'Bennis', firstName: 'Lina', phone: '0611223344',
    sports: [{ id: 1, code: 'MUS', name: 'Musculation', color: '#c62828', active: true }], pack: { id: 1, name: 'Mensuel' },
    insurance: 'PAYE', hasPhoto: false, notes: '', active: true, endDate: '2026-12-21', remainingDays: 21, balance: 0,
    paymentStatus: 'PAYE', situation: 'OK', state: 'UP_TO_DATE',
    ...over,
  } as unknown as MemberView;
}

describe('verdict du scan : règle d’accès', () => {
  it('à jour ou bientôt à renouveler : accès autorisé', () => {
    expect(scanVerdict({ active: true, state: 'UP_TO_DATE' })).toEqual({ granted: true });
    expect(scanVerdict({ active: true, state: 'SOON' })).toEqual({ granted: true });
  });

  it('expiré, impayé, sans abonnement ou désactivé : accès refusé avec la raison', () => {
    expect(scanVerdict({ active: true, state: 'EXPIRED' })).toEqual({ granted: false, reason: 'EXPIRED' });
    expect(scanVerdict({ active: true, state: 'UNPAID' })).toEqual({ granted: false, reason: 'UNPAID' });
    expect(scanVerdict({ active: true, state: 'NONE' })).toEqual({ granted: false, reason: 'NONE' });
    expect(scanVerdict({ active: false, state: 'UP_TO_DATE' })).toEqual({ granted: false, reason: 'INACTIVE' });
  });
});

describe('verdict du scan : écran', () => {
  afterEach(() => {
    vi.useRealTimers();
    delete (navigator as unknown as Record<string, unknown>)['vibrate'];
  });

  function render(inputs: { member?: MemberView | null; message?: string; duration?: number }) {
    TestBed.configureTestingModule({ imports: [ScanVerdict], providers: [importProvidersFrom(LucideAngularModule.pick(APP_ICONS))] });
    const f = TestBed.createComponent(ScanVerdict);
    for (const [k, v] of Object.entries(inputs)) f.componentRef.setInput(k, v);
    f.detectChanges();
    return { f, el: f.nativeElement as HTMLElement };
  }

  it('adhérent à jour : vert, nom, jours restants, fin de période, réglé', () => {
    const { el } = render({ member: scannedMember() });
    expect(el.classList).toContain('ok');
    expect(el.querySelector('.sr-only')!.textContent).toContain('Accès autorisé');
    expect(el.querySelector('.sv-name')!.textContent).toContain('Lina');
    expect(el.querySelector('.sv-num')!.getAttribute('data-value')).toBe('21');
    expect(el.querySelector('.days .sv-label')!.textContent).toContain('jours restants');
    expect(el.textContent).toContain('Réglé');
    expect(el.textContent).toContain('Musculation');
    expect(el.querySelector('.sv-reason')).toBeNull();
  });

  it('photo de l’adhérent quand il en a une, initiales sinon', () => {
    expect(render({ member: scannedMember({ hasPhoto: true }) }).el.querySelector('img.sv-photo')!.getAttribute('src')).toBe('/api/members/7/photo');
    TestBed.resetTestingModule();
    expect(render({ member: scannedMember() }).el.querySelector('.sv-initials')!.textContent).toBe('LB');
  });

  it('abonnement expiré : rouge, raison et jours de retard', () => {
    const { el } = render({ member: scannedMember({ state: 'EXPIRED', remainingDays: -4, balance: 150 }) });
    expect(el.classList).toContain('ko');
    expect(el.querySelector('.sr-only')!.textContent).toContain('Accès refusé');
    expect(el.querySelector('.sv-reason')!.textContent).toContain('Abonnement expiré');
    expect(el.querySelector('.sv-num')!.getAttribute('data-value')).toBe('4');
    expect(el.querySelector('.days .sv-label')!.textContent).toContain('jours de retard');
    expect(el.textContent).toContain('reste à payer');
  });

  it('QR code qui n’est pas une carte : rouge, sans adhérent, avec la raison', () => {
    const { el } = render({ member: null, message: 'QR code expiré' });
    expect(el.classList).toContain('ko');
    expect(el.querySelector('.sv-reason.big')!.textContent).toContain('QR code expiré');
    expect(el.querySelector('.sv-stats')).toBeNull();
  });

  it('vibre et se ferme seul après le délai ; « Fiche » ouvre la fiche', async () => {
    vi.useFakeTimers();
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    const { f, el } = render({ member: scannedMember(), duration: 3500 });
    const closed = vi.fn();
    const opened = vi.fn();
    f.componentInstance.dismissed.subscribe(closed);
    f.componentInstance.openCard.subscribe(opened);
    await vi.advanceTimersByTimeAsync(0);
    expect(vibrate).toHaveBeenCalledWith(80);
    (el.querySelector('.sv-btn.ghost') as HTMLButtonElement).click();
    expect(opened).toHaveBeenCalledWith('A007');
    expect(closed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3500);
    expect(closed).toHaveBeenCalledTimes(1);
  });
});
