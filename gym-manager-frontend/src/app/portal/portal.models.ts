import { MemberView, PaymentStatus } from '../core/models';

/** The signed-in member, as sent by /api/portal/me. `member` is the same computed view as the staff's member card. */
export interface PortalMe {
  memberId: number;
  code: string;
  firstName: string;
  lastName: string;
  phone: string;
  hasPhoto: boolean;
  mustChangePassword: boolean;
  clubName: string;
  currency: string;
  /** The club's day (ISO date). */
  today: string;
  member: MemberView;
  /** wa.me link asking the club to renew; null when the club has no phone. */
  whatsappClub: string | null;
  /** The registered device (this browser); null before the first sign-in recorded one. */
  device: MyDevice | null;
}

/** `since`: club date-time it became the member's device; `changesLeft`: changes possible without the club. */
export interface MyDevice {
  label: string;
  since: string;
  changesLeft: number;
}

/** Token of the member card's QR code; `renewIn`: ms until the server's period ends, `validFor`: ms until the token is refused. */
export interface PortalQr {
  token: string;
  renewIn: number;
  validFor: number;
}

/** A payment of the member; the staff's bookkeeping (who, notes, cancel reasons) is not sent. */
export interface MyPayment {
  id: number;
  receiptNumber: string;
  amount: number;
  methodLabel: string;
  paidOn: string;
  cancelled: boolean;
}

/** A subscription period of the member. */
export interface MySubscription {
  id: number;
  packName: string;
  startDate: string;
  endDate: string;
  months: number;
  amount: number;
  paid: number;
  balance: number;
  paymentStatus: PaymentStatus;
  current: boolean;
  payments: MyPayment[];
}

/** An activity the member is registered to. */
export interface MyActivity {
  id: number;
  name: string;
  startsAt: string;
  location: string | null;
  past: boolean;
}

export type RingTone = 'ok' | 'soon' | 'ko' | 'none';

/** Ring colour by member state: green up to date, orange soon, red expired or unpaid. */
export function ringTone(state: MemberView['state']): RingTone {
  switch (state) {
    case 'UP_TO_DATE':
      return 'ok';
    case 'SOON':
      return 'soon';
    case 'EXPIRED':
    case 'UNPAID':
      return 'ko';
    default:
      return 'none';
  }
}

/**
 * Share of the current period still ahead (0..1): remaining days over the length of the period that ends on
 * `endDate`, from `periodStart`.
 */
export function ringProgress(m: Pick<MemberView, 'periodStart' | 'endDate' | 'remainingDays'>): number {
  if (!m.periodStart || !m.endDate || m.remainingDays === null || m.remainingDays <= 0) return 0;
  const total = (Date.parse(m.endDate) - Date.parse(m.periodStart)) / 86_400_000;
  if (!(total > 0)) return 1;
  return Math.min(1, m.remainingDays / total);
}
