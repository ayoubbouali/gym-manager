import { MemberView } from '../core/models';
import { PortalMe } from './portal.models';

/** A signed-in member for the member area specs. */
export function portalMe(over: Partial<MemberView> = {}, me: Partial<PortalMe> = {}): PortalMe {
  const member = {
    id: 7, code: 'A007', lastName: 'Bennani', firstName: 'Sara', phone: '0646913810', birthDate: null, cin: null,
    registrationDate: '2026-05-08', sportIds: [2], sports: [{ id: 2, code: 'SP02', name: 'Aérobic', color: '#e87ba4', active: true }],
    subscriptionId: 3, periodStart: '2026-11-08', periodCount: 2, packId: 4,
    pack: { id: 4, code: 'P04', name: 'Aérobic - Trimestriel', active: true, months: 3, total: 600 },
    discountId: 1, discount: null, customAmount: null, insurance: 'PAYE', hasPhoto: false, notes: '', active: true, activityIds: [],
    price: 600, servicesPrice: 0, endDate: '2027-02-08', remainingDays: 82, paid: 400, balance: 200,
    paymentStatus: 'PARTIEL', activeMember: true, situation: 'OK', state: 'UP_TO_DATE',
    ...over,
  } as MemberView;
  return {
    memberId: 7, code: 'A007', firstName: 'Sara', lastName: 'Bennani', phone: '0646913810', hasPhoto: false,
    mustChangePassword: false, clubName: 'Club Test', currency: 'DH', today: '2026-11-18', member,
    whatsappClub: 'https://wa.me/212522000000?text=x',
    device: { label: 'iPhone · Safari', since: '2026-11-10T18:30:00', changesLeft: 1 },
    ...me,
  };
}
