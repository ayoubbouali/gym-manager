import { DOCUMENT, Component, computed, effect, inject, signal } from '@angular/core';
import { toDataURL } from 'qrcode';
import { FrDatePipe } from '../../core/format';
import { Reveal } from '../../site/motion';
import { PortalAuthService } from '../portal-auth.service';

/** Address the QR code of the member card leads to: the member's card in the staff application. */
export function cardUrl(origin: string, code: string): string {
  return `${origin}/fiche/${encodeURIComponent(code)}`;
}

/** Membership "pass": photo, name, code and end date on the front, a large QR code on the back; turns on tap. */
@Component({
  selector: 'gm-portal-card',
  imports: [FrDatePipe, Reveal],
  template: `
    @if (portal.me(); as m) {
      <header reveal>
        <p class="p-kicker">Carte de membre</p>
        <h1 class="p-title">Mon pass</h1>
      </header>
      <button type="button" class="pass" [class.flipped]="flipped()" (click)="flipped.set(!flipped())" reveal [reveal]="80"
        [attr.aria-label]="flipped() ? 'Retourner la carte : recto' : 'Retourner la carte : QR code'">
        <span class="face front">
          <span class="top">
            <span class="club">{{ m.clubName }}</span>
            <span class="tag">MEMBRE</span>
          </span>
          <span class="who">
            @if (portal.photoUrl(); as src) {
              <img class="photo" [src]="src" alt="" />
            } @else {
              <span class="photo initials">{{ m.firstName.charAt(0) }}{{ m.lastName.charAt(0) }}</span>
            }
            <span>
              <b class="name">{{ m.firstName }} {{ m.lastName }}</b>
              <span class="code">{{ m.code }}</span>
            </span>
          </span>
          <span class="bottom">
            <span>
              <small>Valable jusqu’au</small>
              <b>{{ m.member.endDate ? (m.member.endDate | frDate) : '—' }}</b>
            </span>
            @if (qr(); as src) {<img class="qr-mini" [src]="src" alt="" />}
          </span>
        </span>
        <span class="face back">
          @if (qr(); as src) {<img class="qr" [src]="src" [alt]="'QR code de la carte ' + m.code" />}
          <b>{{ m.code }}</b>
          <small>Présentez ce code à l’accueil</small>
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
  protected readonly flipped = signal(false);
  protected readonly qr = signal<string | null>(null);
  private readonly url = computed(() => {
    const code = this.portal.me()?.code;
    return code ? cardUrl(this.doc.location.origin, code) : null;
  });

  constructor() {
    effect(() => {
      const url = this.url();
      if (!url) return;
      toDataURL(url, { margin: 1, width: 480, errorCorrectionLevel: 'M' }).then(
        (src) => this.qr.set(src),
        () => this.qr.set(null),
      );
    });
  }
}
