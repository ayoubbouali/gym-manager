import { MemberView } from '../../core/models';

/** A member as returned by a card scan, for the specs. */
export function scannedMember(over: Partial<MemberView> = {}): MemberView {
  return {
    id: 7, code: 'A007', lastName: 'Bennis', firstName: 'Lina', phone: '0611223344',
    sports: [{ id: 1, code: 'MUS', name: 'Musculation', color: '#c62828', active: true }], pack: { id: 1, name: 'Mensuel' },
    insurance: 'PAYE', hasPhoto: false, notes: '', active: true, endDate: '2026-12-21', remainingDays: 21, balance: 0,
    paymentStatus: 'PAYE', situation: 'OK', state: 'UP_TO_DATE',
    ...over,
  } as unknown as MemberView;
}
