import { DOCUMENT, Component, computed, effect, inject, signal } from '@angular/core';
import { toDataURL } from 'qrcode';
import { FrDatePipe, MEMBER_STATE_LABELS } from '../../core/format';
import { Reveal } from '../../site/motion';
import { logoUrl } from '../../site/site-data';
import { PortalAuthService } from '../portal-auth.service';
import { ringTone } from '../portal.models';

/** Address the QR code of the member card leads to: the member's card in the staff application. */
export function cardUrl(origin: string, code: string): string {
  return `${origin}/fiche/${encodeURIComponent(code)}`;
}

/** Largest tilt of the card under the finger or the pointer, in degrees. */
const TILT = 9;

/**
 * Membership "pass": club logo, state, photo, name, code and dates on the front, a large QR code on the back; turns on
 * tap and leans towards the pointer.
 */
@Component({
  selector: 'gm-portal-card',
  imports: [FrDatePipe, Reveal],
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
            <span class="main">
              @if (portal.photoUrl(); as src) {
                <img class="photo" [src]="src" alt="" />
              } @else {
                <span class="photo initials">{{ m.firstName.charAt(0) }}{{ m.lastName.charAt(0) }}</span>
              }
              <span class="side">
                <span class="top">
                  <img class="logo" [src]="logo()" [alt]="m.clubName" />
                  <span class="state" [class]="'state tone-' + tone()">{{ labels[m.member.state] }}</span>
                </span>
                <span class="id">
                  <small>Membre</small>
                  <b class="name">{{ m.firstName }} {{ m.lastName }}</b>
                  <span class="code">{{ m.code }}</span>
                </span>
              </span>
            </span>
            <span class="bottom">
              <span class="dates">
                <span><small>Membre depuis</small><b>{{ m.member.registrationDate | frDate }}</b></span>
                <span><small>Valable jusqu’au</small><b>{{ m.member.endDate ? (m.member.endDate | frDate) : '—' }}</b></span>
              </span>
              @if (qr(); as src) {<img class="qr-mini" [src]="src" alt="" />}
            </span>
          </span>
          <span class="face back">
            <span class="glow" aria-hidden="true"></span>
            <img class="back-logo" [src]="logo()" alt="" />
            <span class="qr-frame">
              @if (qr(); as src) {<img class="qr" [src]="src" [alt]="'QR code de la carte ' + m.code" />}
            </span>
            <b class="back-code">{{ m.code }}</b>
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
  protected readonly labels = MEMBER_STATE_LABELS;
  protected readonly flipped = signal(false);
  protected readonly qr = signal<string | null>(null);
  /** The club's logo, the default one until the club data is loaded. */
  protected readonly logo = signal(logoUrl(undefined));
  protected readonly tone = computed(() => ringTone(this.portal.me()?.member.state ?? 'NONE'));
  /** Rotation and light position following the pointer; flat when it leaves or when motion is reduced. */
  protected readonly tilt = signal({ x: 0, y: 0, gx: 30, gy: 20 });
  private readonly still = this.doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  private readonly url = computed(() => {
    const code = this.portal.me()?.code;
    return code ? cardUrl(this.doc.location.origin, code) : null;
  });

  constructor() {
    this.portal.site().then(
      (d) => this.logo.set(logoUrl(d.club)),
      () => undefined,
    );
    effect(() => {
      const url = this.url();
      if (!url) return;
      toDataURL(url, { margin: 1, width: 480, errorCorrectionLevel: 'M' }).then(
        (src) => this.qr.set(src),
        () => this.qr.set(null),
      );
    });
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
