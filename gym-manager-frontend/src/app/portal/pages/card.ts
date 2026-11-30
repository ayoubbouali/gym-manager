import { DOCUMENT, Component, DestroyRef, InjectionToken, computed, effect, inject, signal, untracked } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { toDataURL } from 'qrcode';
import { FrDatePipe, MEMBER_STATE_LABELS } from '../../core/format';
import { Reveal } from '../../site/motion';
import { logoUrl } from '../../site/site-data';
import { PortalAuthService } from '../portal-auth.service';
import { ringTone } from '../portal.models';

/** Address the QR code of the member card leads to: the staff application checks the token, then opens the card. */
export function scanUrl(origin: string, token: string): string {
  return `${origin}/scan/${encodeURIComponent(token)}`;
}

/** Draws a QR code as an image URL; replaced in the specs, where there is no canvas. */
export const QR_IMAGE = new InjectionToken<(text: string) => Promise<string>>('QR_IMAGE', {
  factory: () => (text) => toDataURL(text, { margin: 1, width: 480, errorCorrectionLevel: 'M' }),
});

/** Rotation of the QR code on the server; also the delay before trying again after a failure. */
const QR_PERIOD_MS = 5000;

/** Largest tilt of the card under the finger or the pointer, in degrees. */
const TILT = 9;

/**
 * Membership "pass": club logo, state, photo, name, code and dates on the front, the QR code on the back; turns on
 * tap and leans towards the pointer. The QR code is a server token renewed every 5 s while the back is shown, and is
 * hidden (no more tokens asked for) whenever the page is not in the foreground.
 */
@Component({
  selector: 'gm-portal-card',
  imports: [FrDatePipe, Reveal, LucideAngularModule],
  template: `
    @if (portal.me(); as m) {
      <header reveal>
        <p class="p-kicker">Carte de membre</p>
        <h1 class="p-title">Mon <span class="p-heat-text">pass</span></h1>
      </header>
      <button type="button" class="pass" [class.flipped]="flipped()" (click)="flipped.set(!flipped())" reveal [reveal]="80"
        (pointermove)="lean($event)" (pointerleave)="straighten()"
        [style.--rx.deg]="tilt().x" [style.--ry.deg]="tilt().y" [style.--gx.%]="tilt().gx" [style.--gy.%]="tilt().gy"
        [attr.aria-label]="flipped() ? 'Retourner la carte : recto' : 'Retourner la carte : QR code'">
        <span class="tilt">
          <span class="face front">
            <span class="glow" aria-hidden="true"></span>
            <img class="watermark" [src]="logo()" alt="" aria-hidden="true" />
            <span class="sheen" aria-hidden="true"></span>
            <span class="top">
              <img class="logo" [src]="logo()" [alt]="m.clubName" />
              <span class="state" [class]="'state tone-' + tone()">{{ labels[m.member.state] }}</span>
            </span>
            <span class="who">
              @if (portal.photoUrl(); as src) {
                <img class="photo" [src]="src" alt="" />
              } @else {
                <span class="photo initials">{{ m.firstName.charAt(0) }}{{ m.lastName.charAt(0) }}</span>
              }
              <span class="id">
                <small>Membre</small>
                <b class="name">{{ m.firstName }} {{ m.lastName }}</b>
                <span class="code">{{ m.code }}</span>
              </span>
            </span>
            <span class="bottom">
              <span class="dates">
                <span><small>Membre depuis</small><b>{{ m.member.registrationDate | frDate }}</b></span>
                <span><small>Valable jusqu’au</small><b>{{ m.member.endDate ? (m.member.endDate | frDate) : '—' }}</b></span>
              </span>
              <span class="qr-hint"><lucide-icon name="qr-code" [size]="22" /><small>Touchez pour afficher le QR code</small></span>
            </span>
          </span>
          <span class="face back">
            <span class="glow" aria-hidden="true"></span>
            <img class="back-logo" [src]="logo()" alt="" />
            <span class="qr-frame">
              @if (!foreground()) {
                <span class="qr-masked hidden-page"><lucide-icon name="eye-off" [size]="22" />QR code masqué : revenez sur l’application pour l’afficher.</span>
              } @else if (offline()) {
                <span class="qr-masked offline"><lucide-icon name="triangle-alert" [size]="22" />QR code indisponible : vérifiez votre connexion.</span>
              } @else if (qr(); as src) {
                <img class="qr" [src]="src" [alt]="'QR code de la carte ' + m.code" />
              } @else {
                <span class="qr-masked loading" aria-hidden="true"></span>
              }
            </span>
            <span class="back-line">
              @if (foreground() && !offline() && qr()) {
                @for (n of [serial()]; track n) {
                  <svg class="countdown" viewBox="0 0 36 36" aria-hidden="true" [style.--period.ms]="period" [style.--start.ms]="renewIn() - period">
                    <circle class="track" cx="18" cy="18" r="15" />
                    <circle class="left" cx="18" cy="18" r="15" pathLength="100" />
                  </svg>
                }
              }
              <b class="back-code">{{ m.code }}</b>
            </span>
            <small>Présentez ce code à l’accueil</small>
          </span>
        </span>
      </button>
      <p class="hint p-muted p-small">Touchez la carte pour la retourner.</p>
    }
  `,
  styleUrl: './card.scss',
})
export class PortalCardPage {
  protected readonly portal = inject(PortalAuthService);
  private readonly doc = inject(DOCUMENT);
  private readonly qrImage = inject(QR_IMAGE);
  protected readonly labels = MEMBER_STATE_LABELS;
  protected readonly flipped = signal(false);
  protected readonly qr = signal<string | null>(null);
  /** The club's logo, the default one until the club data is loaded. */
  protected readonly logo = signal(logoUrl(undefined));
  protected readonly tone = computed(() => ringTone(this.portal.me()?.member.state ?? 'NONE'));
  /** Rotation and light position following the pointer; flat when it leaves or when motion is reduced. */
  protected readonly tilt = signal({ x: 0, y: 0, gx: 30, gy: 20 });
  private readonly still = this.doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  /** The page is shown and its window has the focus: otherwise the QR code is hidden and no token is asked for. */
  protected readonly foreground = signal(true);
  /** The last token could not be obtained. */
  protected readonly offline = signal(false);
  /** Bumped at each new QR code, to restart the countdown ring. */
  protected readonly serial = signal(0);
  protected readonly period = QR_PERIOD_MS;
  /** Time left in the server's period when the current QR code arrived: the ring starts that far into its 5 s. */
  protected readonly renewIn = signal(QR_PERIOD_MS);
  /** Current renewal loop; a stopped loop drops the results still in flight. */
  private run = 0;
  private next?: ReturnType<typeof setTimeout>;
  private expiry?: ReturnType<typeof setTimeout>;

  constructor() {
    // the club may replace its logo while the card is shown
    effect(() => {
      this.portal.changes();
      untracked(() => this.portal.site().then((d) => this.logo.set(logoUrl(d.club)), () => undefined));
    });
    const win = this.doc.defaultView;
    // starts from visibility only: a window may have no focus at load (in-app browsers) and a tap does not fire `focus`
    const update = () => this.foreground.set(this.doc.visibilityState !== 'hidden');
    const hide = () => this.foreground.set(false);
    update();
    this.doc.addEventListener('visibilitychange', update);
    this.doc.addEventListener('pointerdown', update);
    win?.addEventListener('blur', hide);
    win?.addEventListener('focus', update);
    inject(DestroyRef).onDestroy(() => {
      this.doc.removeEventListener('visibilitychange', update);
      this.doc.removeEventListener('pointerdown', update);
      win?.removeEventListener('blur', hide);
      win?.removeEventListener('focus', update);
      this.stop();
    });
    const active = computed(() => this.flipped() && this.foreground() && !!this.portal.me());
    effect(() => {
      const on = active();
      untracked(() => (on ? this.start() : this.stop()));
    });
  }

  private start(): void {
    this.stop();
    void this.renew(this.run);
  }

  private stop(): void {
    this.run++;
    clearTimeout(this.next);
    clearTimeout(this.expiry);
    this.qr.set(null);
    this.offline.set(false);
  }

  /**
   * Shows a new QR code and asks for the next one when the server's period ends (`renewIn`), so that each code is
   * scannable for a full period; it is hidden once the server stops accepting it (`validFor`). On failure, tries again
   * one period later.
   */
  private async renew(run: number): Promise<void> {
    let next = QR_PERIOD_MS;
    try {
      const { token, renewIn, validFor } = await this.portal.qr();
      if (run !== this.run) return;
      next = Math.max(0, renewIn);
      const src = await this.qrImage(scanUrl(this.doc.location.origin, token));
      if (run !== this.run) return;
      this.qr.set(src);
      this.offline.set(false);
      this.renewIn.set(Math.min(next, QR_PERIOD_MS));
      this.serial.update((n) => n + 1);
      clearTimeout(this.expiry);
      this.expiry = setTimeout(() => run === this.run && this.qr.set(null), validFor);
    } catch {
      if (run !== this.run) return;
      clearTimeout(this.expiry);
      this.qr.set(null);
      this.offline.set(true);
    }
    this.next = setTimeout(() => void this.renew(run), next);
  }

  protected lean(ev: PointerEvent): void {
    if (this.still) return;
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const px = (ev.clientX - r.left) / r.width;
    const py = (ev.clientY - r.top) / r.height;
    this.tilt.set({ x: (0.5 - py) * TILT * 2, y: (px - 0.5) * TILT * 2, gx: px * 100, gy: py * 100 });
  }

  protected straighten(): void {
    this.tilt.set({ x: 0, y: 0, gx: 30, gy: 20 });
  }
}
