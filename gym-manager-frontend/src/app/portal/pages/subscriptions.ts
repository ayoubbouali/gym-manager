import { Component, effect, inject, signal, untracked } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { FrDatePipe, PAYMENT_STATUS_LABELS, openPdf } from '../../core/format';
import { Reveal } from '../../site/motion';
import { PortalAuthService } from '../portal-auth.service';
import { MyPayment, MySubscription } from '../portal.models';

const STATUS_TONE: Record<string, string> = { PAYE: 'ok', PARTIEL: 'soon', IMPAYE: 'ko' };

/** Subscription periods with their payments and receipts. */
@Component({
  selector: 'gm-portal-subscriptions',
  imports: [LucideAngularModule, FrDatePipe, Reveal],
  template: `
    <header class="head" reveal>
      <div class="p-grow">
        <p class="p-kicker">Historique</p>
        <h1 class="p-title">Mes abonnements</h1>
      </div>
      @if (portal.me()?.whatsappClub; as wa) {
        <a class="p-btn p-btn-primary p-btn-sm" [href]="wa" target="_blank" rel="noopener">
          <lucide-icon name="refresh-cw" [size]="16" /> Renouveler
        </a>
      }
    </header>
    @if (periods(); as list) {
      @for (s of list; track s.id; let i = $index) {
        <section class="p-card period" [class.current]="s.current" reveal [reveal]="i * 60">
          <div class="period-head">
            <div class="p-grow">
              <h2>{{ s.packName }} @if (s.current) {<span class="p-pill plain now">en cours</span>}</h2>
              <p class="p-muted p-small">du {{ s.startDate | frDate }} au {{ s.endDate | frDate }}</p>
            </div>
            <span class="p-pill" [class]="tone[s.paymentStatus]">{{ statusLabels[s.paymentStatus] }}</span>
          </div>
          <dl class="amounts">
            <div><dt>Montant</dt><dd>{{ portal.money(s.amount) }}</dd></div>
            <div><dt>Payé</dt><dd>{{ portal.money(s.paid) }}</dd></div>
            <div><dt>Reste</dt><dd [class.due]="s.balance > 0">{{ portal.money(s.balance) }}</dd></div>
          </dl>
          @if (s.payments.length) {
            <ul class="payments">
              @for (p of s.payments; track p.id) {
                <li [class.cancelled]="p.cancelled">
                  <span class="p-grow">
                    <b>{{ portal.money(p.amount) }}</b>
                    <small class="p-muted">{{ p.paidOn | frDate }} · {{ p.methodLabel }} · n° {{ p.receiptNumber }}</small>
                  </span>
                  @if (p.cancelled) {
                    <span class="p-pill plain">annulé</span>
                  } @else {
                    <button type="button" class="p-btn p-btn-ghost p-btn-sm" (click)="receipt(p)" [attr.aria-label]="'Reçu ' + p.receiptNumber">
                      <lucide-icon name="file-text" [size]="16" /> Reçu
                    </button>
                  }
                </li>
              }
            </ul>
          } @else {
            <p class="p-muted p-small">Aucun paiement sur cette période.</p>
          }
        </section>
      } @empty {
        <p class="p-card p-empty">Aucun abonnement pour le moment.</p>
      }
    } @else if (failed()) {
      <p class="p-card p-empty">Impossible de charger vos abonnements.</p>
    } @else {
      <p class="p-empty">Chargement…</p>
    }
  `,
  styleUrl: './subscriptions.scss',
})
export class PortalSubscriptionsPage {
  protected readonly portal = inject(PortalAuthService);
  protected readonly periods = signal<MySubscription[] | null>(null);
  protected readonly failed = signal(false);
  protected readonly statusLabels = PAYMENT_STATUS_LABELS;
  protected readonly tone = STATUS_TONE;

  constructor() {
    // loaded again each time the club changes something (a payment, a period)
    effect(() => {
      this.portal.changes();
      untracked(() =>
        this.portal.subscriptions().then(
          (list) => {
            this.periods.set(list);
            this.failed.set(false);
          },
          () => this.failed.set(!this.periods()),
        ),
      );
    });
  }

  protected receipt(p: MyPayment): void {
    openPdf(`/api/portal/payments/${p.id}/receipt.pdf`);
  }
}
