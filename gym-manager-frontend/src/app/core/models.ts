/** API models (mirror of the Java views). Money values are numbers, dates ISO strings. */

/** Menu pages a role opens (Accueil and Mon compte are open to everyone), then two write rights. Checked by the server. */
export type Permission =
  | 'MEMBERS' | 'MEMBER_CARD' | 'PACKS' | 'DISCOUNTS' | 'SPORTS' | 'ACTIVITIES' | 'STAFF' | 'PAYROLL' | 'CHARGES' | 'BUSINESS' | 'PAYMENTS'
  | 'ALERTS' | 'STATS' | 'SETTINGS' | 'EDIT_REFERENTIALS' | 'MANAGE_PAYMENTS' | 'MANAGE_CHARGES' | 'MANAGE_BUSINESS';
export type PaymentStatus = 'PAYE' | 'PARTIEL' | 'IMPAYE';
export type PaymentMethod = 'ESPECES' | 'CARTE' | 'VIREMENT';
export type Insurance = 'PAYE' | 'IMPAYE';
/** NONE: the member has no subscription period at all. */
export type Situation = 'EXPIRED' | 'SOON' | 'FOLLOW' | 'OK' | 'NONE';
/** Remaining days of the paid period combined with the payment status. NONE: no subscription period. */
export type MemberState = 'EXPIRED' | 'UNPAID' | 'SOON' | 'UP_TO_DATE' | 'NONE';
export type PayMode = 'COMMISSION' | 'FIXED';

/** `role`: access level enforced by the server; `roleName`: the club's name for the user's role. */
export interface User {
  id: number;
  username: string;
  permissions: Permission[];
  active: boolean;
  mustChangePassword: boolean;
  email: string | null;
  roleId: number;
  roleName: string;
  phone: string | null;
  hasPhoto: boolean;
}

export interface UserRoleView {
  id: number;
  name: string;
  permissions: Permission[];
  userCount: number;
}

export interface AppConfig {
  clubName: string;
  clubAddress: string;
  clubPhone: string;
  logoVersion: string | null;
  /** Displayed symbol: the only source for amounts. */
  currency: string;
  currencyCode: string;
  /** ISO 3166 code of the club's country: phone fields open on it. */
  country: string;
  city: string;
  /** Derived from the country and city (never edited directly). */
  timezone: string;
  dialCode: string | null;
  /** Example mobile number in national format for the club's country. */
  phoneExample: string;
  cumulative: boolean;
  rounding: string;
  soonThreshold: number;
  followThreshold: number;
  pageSize: number;
  today: string;
  now: string;
}

export interface SportRef { id: number; code: string; name: string; color: string; active: boolean; }
export interface StaffRef { id: number; code: string; name: string; active: boolean; }
/** Staff offered in a picker; `coach`: their function is "Coach", the only one that supervises sports. */
export interface StaffOption extends StaffRef { coach: boolean; internal: boolean; }
export interface FunctionView { id: number; label: string; active: boolean; }
export interface DurationView { id: number; label: string; months: number; active: boolean; }
export interface DiscountView { id: number; code: string; name: string; percent: number; active: boolean; system: boolean; }
export interface PackRef { id: number; code: string; name: string; active: boolean; months: number; total: number; }

export interface PackView {
  id: number; code: string; name: string; active: boolean;
  sportId: number; sport: SportRef; durationId: number; duration: DurationView;
  monthlyPrice: number; discountId: number; discount: DiscountView; total: number;
}

/** A member's note left untreated for at least a day; `notesUpdatedOn` null: written before the reminders existed. */
export interface NoteReminder {
  memberId: number; code: string; name: string; notes: string; notesUpdatedOn: string | null;
}

export type NoteReminderChoice = 'DONE' | 'LATER';

export interface MemberView {
  id: number; code: string; lastName: string; firstName: string; phone: string;
  birthDate: string | null; cin: string | null; registrationDate: string;
  sportIds: number[]; sports: SportRef[];
  /** Subscription fields are null for a member without subscription (situation NONE). */
  subscriptionId: number | null; periodStart: string | null; periodCount: number;
  packId: number | null; pack: PackRef | null; discountId: number | null; discount: DiscountView | null;
  /** Price typed by hand for the current period (replaces pack price and discount), null otherwise. */
  customAmount: number | null;
  insurance: Insurance; hasPhoto: boolean; notes: string; active: boolean; activityIds: number[];
  price: number | null;
  /** Business items linked to the member and due this month; what is left to collect of them is in `balance`. */
  servicesPrice: number;
  endDate: string | null; remainingDays: number | null;
  paid: number; balance: number;
  /** Null without subscription: nothing is due, so there is no payment status. */
  paymentStatus: PaymentStatus | null; activeMember: boolean; situation: Situation; state: MemberState;
}

export interface PaymentView {
  id: number; receiptNumber: string; memberId: number; memberCode: string; memberName: string;
  subscriptionId: number; packName: string; periodStart: string; periodEnd: string;
  /** Part of `amount` earned on the month's paying activities; null when none. */
  amount: number; activityShare: number | null; method: PaymentMethod; methodLabel: string; paidOn: string; note: string;
  createdAt: string; createdBy: string; updatedAt: string | null; updatedBy: string | null;
  cancelled: boolean; cancelledAt: string | null; cancelledBy: string | null; cancelReason: string | null;
}

export interface SubscriptionView {
  id: number; memberId: number; packId: number; packName: string; discountId: number; discountName: string;
  startDate: string; endDate: string; months: number; amount: number; paid: number; balance: number;
  paymentStatus: PaymentStatus; current: boolean;
  /** RG-JOURS: days this period adds to "Reste de jours" (from today, 0 when unpaid). */
  countedDays: number; createdAt: string; createdBy: string; payments: PaymentView[];
}

export interface SalaryPaymentView {
  id: number; slipNumber: string; staffId: number; staffCode: string; staffName: string; period: string;
  amount: number; method: PaymentMethod; methodLabel: string; paidOn: string; note: string;
  createdAt: string; createdBy: string; cancelled: boolean; cancelledAt: string | null; cancelledBy: string | null; cancelReason: string | null;
}

/**
 * {@code due} = {@code salary} + {@code bonus}; a month is paid in one go. {@code revenue}: cashed this month on the
 * sports the staff member coaches, null when they coach none. {@code paidOn}: date of the month's payment, null while unpaid.
 */
export interface PayrollRow {
  staff: StaffView; salary: number; bonus: number; bonusNote: string | null;
  /** Part of the month's paying activities the staff member manages (`activities`); null when none. `due` includes it. */
  activityShare: number | null; activities: ActivityShareView[]; revenue: number | null;
  due: number; paid: number; balance: number; status: PaymentStatus; paidOn: string | null;
  detail: SalaryDetail; payments: SalaryPaymentView[];
}

export interface ActivityShareView {
  id: number; code: string; name: string; date: string; registrationCount: number; price: number; revenue: number; percent: number; amount: number;
}

export interface PayrollMonth {
  period: string; from: string; to: string; currentMonth: boolean; rows: PayrollRow[];
  totalDue: number; totalPaid: number; totalBalance: number;
}

export interface SlotView { dayOfWeek: number; start: string; end: string; }

export interface SportView {
  id: number; code: string; name: string; color: string; capacity: number; monthlyPrice: number; active: boolean;
  coachIds: number[]; coaches: StaffRef[]; schedules: SlotView[]; scheduleSummary: string;
  memberCount: number; fillPercent: number;
}

/** {@code price}: monthly price counted this month ({@code periodAmount} ÷ {@code months}). */
export interface SalaryLine {
  memberId: number; code: string; name: string; pack: string; registrationDate: string;
  months: number; periodAmount: number; price: number; factor: number; sports: string[];
}

/** {@code from}/{@code to}: start dates of the new registrations counted from this month on. */
export interface SalaryDetail {
  month: string; from: string; to: string; cutoffDay: number; shareRaw: string; sharePercent: number; base: number;
  multiCoach: 'FULL' | 'SPLIT'; lines: SalaryLine[];
}

export interface StaffView {
  id: number; code: string; lastName: string; firstName: string; name: string; phone: string;
  functionId: number; function: FunctionView | null; sportIds: number[]; sports: SportRef[];
  /** One of the club's owners: no pay mode (`payMode` null), never in the payroll. */
  internal: boolean;
  payMode: PayMode | null; fixedSalary: number | null; active: boolean; salary: number; salaryDetail: SalaryDetail;
  /** Distinct active members with a paid or partial subscription in the coached sports; null when coaching none. */
  activeMembers: number | null;
  /** Part of this month's paying activities they manage; null when none. Not included in `salary`. */
  activityShare: number | null;
  hasPhoto: boolean;
}

export interface StaffList { rows: StaffView[]; payroll: number; activeCount: number; }

export interface ActivityView {
  id: number; code: string; name: string; description: string; price: number;
  startsAt: string; location: string; maxPlaces: number | null; managerId: number; manager: StaffRef | null;
  /** Paying activity (price > 0); its revenue = price × registered members, counted in the month of the activity. */
  active: boolean; paid: boolean; past: boolean; registrationCount: number; remainingPlaces: number | null; full: boolean; revenue: number;
  /** Manager's percent of `revenue`; null for a free activity or an internal manager. `managerShare` also null when inactive. */
  managerPercent: number | null; managerShare: number | null;
}

export interface RegistrationView {
  id: number; memberId: number; activityId: number; createdAt: string;
  memberCode: string; memberName: string; activityCode: string; activityName: string;
  activityStartsAt: string; activityLocation: string;
}

/** Member area access. `device`: the registered device; `pendingDevice`: a device refused at sign-in, awaiting approval. */
export interface PortalAccess {
  status: 'NONE' | 'PENDING' | 'ACTIVE';
  lastLoginAt: string | null;
  device: { label: string; since: string; lastSeenAt: string } | null;
  pendingDevice: { label: string; requestedAt: string } | null;
  /** Device changes the member may still make alone; null without an access. */
  deviceChangesLeft: number | null;
}

/** The member behind a QR code scanned at the desk. */
export interface ScannedMember {
  code: string;
  member: MemberView;
}

export interface MemberCard {
  member: MemberView; activities: ActivityView[]; alertMessage: string | null; whatsappLink: string | null;
  subscriptions: SubscriptionView[]; renewalStart: string; portalAccess: PortalAccess;
}

/** Phone and CIN checks run when a field of the member form is left: an error blocks saving, a warning does not. */
export interface MemberCheck {
  phoneError: string | null; phoneWarning: string | null; cinError: string | null;
}

export interface MemberPreview {
  price: number; endDate: string; remainingDays: number; situation: Situation;
}

export interface Dashboard {
  activeMembers: number; alertCount: number; upcomingActivityCount: number;
  cashedThisMonth: number; toCollect: number;
  bySport: { id: number; code: string; name: string; color: string; count: number; capacity: number }[];
  upcoming: ActivityView[];
}

export interface AlertRow {
  id: number; code: string; firstName: string; lastName: string; phone: string; pack: string;
  endDate: string; remainingDays: number; situation: Situation; balance: number; paymentStatus: PaymentStatus;
  message: string; whatsappLink: string | null;
}

export interface Alerts { alertCount: number; soonThreshold: number; followThreshold: number; rows: AlertRow[]; }

export interface PayrollStats {
  from: string; to: string; staffId: number | null;
  totalDue: number; totalPaid: number; totalBalance: number; paymentCount: number;
  monthly: { month: string; due: number; paid: number; balance: number }[];
  byStaff: { staffId: number; code: string; name: string; function: string | null; payMode: PayMode | 'INTERNAL'; active: boolean;
    due: number; paid: number; balance: number; paymentCount: number }[];
  payments: SalaryPaymentView[];
}

export interface Stats {
  from: string; to: string;
  kpis: { revenue: number; unpaidAmount: number; unpaidInsuranceCount: number; activeMembers: number };
  byMethod: { method: PaymentMethod; label: string; amount: number; count: number }[];
  monthly: { month: string; amount: number }[];
  quarterly: { year: number; quarter: number; amount: number }[];
  yearly: { year: number; amount: number }[];
  bySport: { id: number; name: string; color: string; active: boolean; amount: number }[];
  activities: { id: number; code: string; name: string; date: string; price: number; count: number; revenue: number; managerShare: number | null }[];
  bySource: { key: 'SUBSCRIPTIONS' | 'ACTIVITIES' | 'BUSINESS'; label: string; amount: number }[];
  monthlyBySource: { month: string; subscriptions: number; activities: number; business: number; total: number }[];
  businessByCategory: { category: BusinessCategory; label: string; amount: number }[];
}

export interface SettingDef {
  key: string; group: string; type: string; label: string; defaultValue: string;
  required: boolean; min: number | null; max: number | null; options: { value: string; label: string }[];
}

export type PurgeReason = 'INACTIVE' | 'EXPIRED' | 'NO_SUBSCRIPTION';

/** Paramètres › Suppression auto: members the next nightly run would delete, with the saved settings. */
export interface PurgePreview {
  enabled: boolean;
  months: number;
  members: { id: number; code: string; name: string; reason: PurgeReason; since: string }[];
}

export interface SettingsPayload {
  groups: Record<string, string>;
  definitions: SettingDef[];
  /** Secret values are always '' in `values`; this tells whether one is stored on the server. */
  values: Record<string, string>;
  secretsSet: Record<string, boolean>;
  nextCodes: Record<string, string>;
  /** Official lists offered by the Régional tab. */
  regional: RegionalOptions;
}

export interface CurrencyOption { code: string; label: string; symbol: string; }
/** Only countries with a dial code. `currencyCode` is null when unknown. `timezone` is the official one (the capital's). */
export interface CountryOption {
  code: string; label: string; dialCode: string; currencyCode: string | null; timezone: string; example: string; primary: boolean;
}
/** Countries offered by the phone fields. `primary`: main country of its dial code (US for +1). */
export interface PhoneCountry { code: string; label: string; dialCode: string; example: string; primary: boolean; }
export interface RegionalOptions { currencies: CurrencyOption[]; countries: CountryOption[]; }

export interface ApiError { message: string; field?: string; code?: string; }

// ------------------------------------------------------------------ charges

export type ChargeCategory = 'ELECTRICITE' | 'EAU' | 'INTERNET' | 'LOYER' | 'MENAGE' | 'ENTRETIEN' | 'AUTRE';

/**
 * Permanent: due every month from `startPeriod` to `endPeriod` (null while running); with `autoPay`, settled every month with
 * `amount`. One-off: `period`, `amount` null while unknown.
 */
export interface ChargeView {
  id: number;
  label: string;
  category: ChargeCategory;
  categoryLabel: string;
  permanent: boolean;
  period: string | null;
  amount: number | null;
  startPeriod: string | null;
  endPeriod: string | null;
  active: boolean;
  autoPay: boolean;
  autoMethod: PaymentMethod | null;
  note: string;
  paymentCount: number;
  totalPaid: number;
}

export interface ChargePaymentView {
  id: number;
  chargeId: number;
  period: string;
  amount: number;
  method: PaymentMethod;
  methodLabel: string;
  paidOn: string;
  note: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string | null;
  updatedBy: string | null;
}

/** A charge due for a month: paid (`payment`) or to pay (`expected`: known amount). `scheduled`: coming month of an automatic charge. */
export interface ChargeDue {
  charge: ChargeView;
  period: string;
  expected: number | null;
  payment: ChargePaymentView | null;
  scheduled: boolean;
}

export interface ChargeMonth {
  period: string;
  currentMonth: boolean;
  rows: ChargeDue[];
  totalPaid: number;
  toPayCount: number;
  toPayKnown: number;
}

export interface ChargeStats {
  from: string;
  to: string;
  totalCharges: number;
  toPayCount: number;
  toPayKnown: number;
  revenue: number;
  salaries: number;
  profit: number;
  monthly: { month: string; revenue: number; salaries: number; charges: number; profit: number }[];
  byCategory: { category: ChargeCategory; label: string; amount: number }[];
  toPay: ChargeDue[];
  paid: ChargeDue[];
}

// ------------------------------------------------------------------ registrations

export interface RegistrationStats {
  from: string;
  to: string;
  newMembers: number;
  renewals: number;
  ended: number;
  renewed: number;
  departures: number;
  renewalRate: number | null;
  net: number;
  monthly: { month: string; newMembers: number; renewals: number; departures: number }[];
  bySport: { id: number; name: string; color: string; count: number }[];
  byDuration: { label: string; count: number }[];
  byAge: { label: string; count: number }[];
  newMemberRows: { id: number; code: string; name: string; registrationDate: string; sports: SportRef[]; packName: string | null }[];
}

// ------------------------------------------------------------------ business

export type BusinessCategory = 'EQUIPEMENT' | 'VETEMENTS' | 'NUTRITION' | 'COACHING' | 'SEANCE_PRIVEE' | 'PROGRAMME' | 'AUTRE';

/**
 * Sale or service of the club, the revenue mirror of a charge. Permanent: due every month from `startPeriod` to `endPeriod`, `amount`
 * being the expected monthly amount; with `autoPay`, collected every month. One-off: `period`. `member`: member it is sold to.
 */
export interface BusinessView {
  id: number;
  label: string;
  category: BusinessCategory;
  categoryLabel: string;
  permanent: boolean;
  period: string | null;
  amount: number | null;
  startPeriod: string | null;
  endPeriod: string | null;
  active: boolean;
  autoPay: boolean;
  autoMethod: PaymentMethod | null;
  memberId: number | null;
  member: { id: number; code: string; name: string } | null;
  note: string;
  paymentCount: number;
  totalPaid: number;
}

export type BusinessPaymentView = ChargePaymentView & { businessId: number };

/** An item due for a month: collected (`payment`) or to collect (`expected`: known amount). `scheduled`: coming month of an automatic item. */
export interface BusinessDue {
  item: BusinessView;
  period: string;
  expected: number | null;
  payment: BusinessPaymentView | null;
  scheduled: boolean;
}

export interface BusinessMonth {
  period: string;
  currentMonth: boolean;
  rows: BusinessDue[];
  totalPaid: number;
  toCollectCount: number;
  toCollectKnown: number;
}
