import { Component, DOCUMENT, DestroyRef, afterNextRender, computed, inject, input, output } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { FrDatePipe, MoneyPipe } from '../../core/format';
import { MemberView } from '../../core/models';

export type RefusalReason = 'EXPIRED' | 'UNPAID' | 'NONE' | 'INACTIVE';

/**
 * Whether the member may come in: a running, paid period. A period about to end (SOON) still lets the member in;
 * an unpaid one does not, the desk settles it first.
 */
export function scanVerdict(m: Pick<MemberView, 'active' | 'state'>): { granted: true } | { granted: false; reason: RefusalReason } {
  if (!m.active) return { granted: false, reason: 'INACTIVE' };
  switch (m.state) {
    case 'UP_TO_DATE':
    case 'SOON':
      return { granted: true };
    case 'EXPIRED':
    case 'UNPAID':
    case 'NONE':
      return { granted: false, reason: m.state };
  }
}

const REASONS: Record<RefusalReason, { icon: string; label: string }> = {
  EXPIRED: { icon: 'calendar-clock', label: 'Abonnement expiré' },
  UNPAID: { icon: 'wallet', label: 'Impayé' },
  NONE: { icon: 'ban', label: 'Sans abonnement' },
  INACTIVE: { icon: 'user-minus', label: 'Adhérent désactivé' },
};

/** Full-screen verdict of a scanned card: green (let in) or red, with the member's face and what is left of their period. */
@Component({
  selector: 'app-scan-verdict',
  imports: [LucideAngularModule, FrDatePipe, MoneyPipe],
  host: { '[class]': "granted() ? 'sv ok' : 'sv ko'", role: 'alert', '(click)': 'dismissed.emit()', '(keydown.escape)': 'dismissed.emit()' },
  template: `
    <span class="sr-only">{{ granted() ? 'Accès autorisé' : 'Accès refusé' }}{{ m() ? ' : ' + m()!.firstName + ' ' + m()!.lastName : '' }}</span>
    <div class="sv-glow" aria-hidden="true"></div>
    <div class="sv-stage">
      <div class="sv-hero" aria-hidden="true">
        <i class="sv-pulse"></i><i class="sv-pulse late"></i>
        <svg class="sv-ring" viewBox="0 0 200 200"><circle cx="100" cy="100" r="96" /></svg>
        @if (m(); as mb) {
          @if (mb.hasPhoto) {
            <img class="sv-photo" [src]="'/api/members/' + mb.id + '/photo'" alt="" />
          } @else {
            <div class="sv-photo sv-initials">{{ mb.firstName[0] }}{{ mb.lastName[0] }}</div>
          }
        } @else {
          <div class="sv-photo sv-blank"><lucide-icon name="qr-code" [size]="64" /></div>
        }
        <span class="sv-seal">
          <svg viewBox="0 0 52 52">
            @if (granted()) {
              <path d="M14 27 l8 8 l17 -18" />
            } @else {
              <path d="M17 17 L35 35" /><path class="second" d="M35 17 L17 35" />
            }
          </svg>
        </span>
      </div>

      @if (m(); as mb) {
        <h2 class="sv-name">{{ mb.firstName }} <strong>{{ mb.lastName }}</strong></h2>
        <p class="sv-sub">
          <span class="sv-code">{{ mb.code }}</span>
          @if (mb.pack) {<span class="sv-dot" aria-hidden="true"></span>{{ mb.pack.name }}}
        </p>
        @if (refusal(); as r) {
          <p class="sv-reason"><lucide-icon [name]="r.icon" [size]="16" /> {{ r.label }}</p>
        } @else if (mb.state === 'SOON') {
          <p class="sv-reason soon"><lucide-icon name="hourglass" [size]="16" /> Bientôt à renouveler</p>
        }
        <div class="sv-stats">
          <div class="sv-tile days" [class.bad]="mb.state === 'EXPIRED'" [class.warn]="mb.state === 'SOON'">
            @if (days() !== null) {
              <span class="sv-num" [style.--n]="days()" [attr.data-value]="days()"></span>
              <span class="sv-label">{{ mb.state === 'EXPIRED' ? 'jours de retard' : days() === 1 ? 'jour restant' : 'jours restants' }}</span>
            } @else {
              <span class="sv-num empty">—</span><span class="sv-label">aucune période</span>
            }
          </div>
          <div class="sv-tile">
            <lucide-icon name="calendar-days" [size]="18" />
            <span class="sv-val">{{ mb.endDate ? (mb.endDate | frDate) : '—' }}</span>
            <span class="sv-label">fin de période</span>
          </div>
          <div class="sv-tile" [class.bad]="mb.balance > 0">
            <lucide-icon [name]="mb.balance > 0 ? 'wallet' : 'circle-check'" [size]="18" />
            <span class="sv-val">{{ mb.balance > 0 ? (mb.balance | money) : 'Réglé' }}</span>
            <span class="sv-label">{{ mb.balance > 0 ? 'reste à payer' : 'paiement' }}</span>
          </div>
        </div>
        @if (mb.sports.length) {
          <div class="sv-sports">
            @for (s of mb.sports; track s.id) {<span class="sv-sport"><i [style.background]="s.color"></i>{{ s.name }}</span>}
          </div>
        }
      } @else {
        <p class="sv-reason big">{{ message() }}</p>
      }

      <div class="sv-actions">
        @if (m(); as mb) {
          <button type="button" class="sv-btn ghost" (click)="$event.stopPropagation(); openCard.emit(mb.code)">
            <lucide-icon name="id-card" [size]="18" /> Fiche
          </button>
        }
        <button type="button" class="sv-btn" (click)="$event.stopPropagation(); dismissed.emit()" autofocus>
          <lucide-icon name="scan-qr-code" [size]="18" /> Suivant
        </button>
      </div>
    </div>
    @if (duration()) {
      <div class="sv-timer" aria-hidden="true"><i [style.animation-duration.ms]="duration()"></i></div>
    }
  `,
  styleUrl: './scan-verdict.scss',
})
export class ScanVerdict {
  /** Member behind the card; null for a QR code that is not a valid card (see `message`). */
  readonly member = input<MemberView | null>(null);
  readonly message = input('');
  /** Auto-close delay in ms; 0 keeps it until the user closes it. */
  readonly duration = input(0);
  readonly dismissed = output<void>();
  readonly openCard = output<string>();

  protected readonly m = this.member;
  private readonly verdict = computed(() => {
    const m = this.member();
    return m ? scanVerdict(m) : ({ granted: false, reason: null } as const);
  });
  protected readonly granted = computed(() => this.verdict().granted);
  protected readonly refusal = computed(() => {
    const v = this.verdict();
    return !v.granted && v.reason ? REASONS[v.reason] : null;
  });
  protected readonly days = computed(() => {
    const m = this.member();
    if (!m || m.state === 'NONE' || m.remainingDays === null) return null;
    return Math.abs(m.remainingDays);
  });

  constructor() {
    const win = inject(DOCUMENT).defaultView;
    let close: ReturnType<typeof setTimeout> | undefined;
    // inputs are only set once the component is rendered
    afterNextRender(() => {
      const granted = this.granted();
      win?.navigator.vibrate?.(granted ? 80 : [120, 80, 120]);
      chime(win, granted);
      if (this.duration()) close = setTimeout(() => this.dismissed.emit(), this.duration());
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(close));
  }
}

/** Short two-note sound: rising for a granted access, low and doubled for a refusal. Silent where Web Audio is missing. */
function chime(win: Window | null, granted: boolean): void {
  const audio = win as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext } | null;
  const Ctx = audio?.AudioContext ?? audio?.webkitAudioContext;
  if (!Ctx) return;
  try {
    const ctx = new Ctx();
    const notes = granted ? [[880, 0], [1318.5, 0.09]] : [[220, 0], [196, 0.16]];
    for (const [freq, at] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = granted ? 'sine' : 'triangle';
      osc.frequency.value = freq;
      const t = ctx.currentTime + at;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.3);
    }
    setTimeout(() => void ctx.close().catch(() => undefined), 800);
  } catch {
    // no sound is fine
  }
}
