import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { FrDatePipe, MEMBER_STATE_LABELS } from '../../core/format';
import { CountUp, Reveal } from '../../site/motion';
import { Session, SiteEvent, nextSession, sessionWhen, sessions } from '../../site/site-data';
import { PortalAuthService } from '../portal-auth.service';
import { ringProgress, ringTone } from '../portal.models';

const RADIUS = 54;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** Home: days left on a ring coloured by state, what is left to pay, pack and sports, next session. */
@Component({
  selector: 'gm-portal-home',
  imports: [RouterLink, LucideAngularModule, FrDatePipe, CountUp, Reveal],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class PortalHomePage {
  protected readonly portal = inject(PortalAuthService);
  protected readonly me = this.portal.me;
  protected readonly labels = MEMBER_STATE_LABELS;
  protected readonly circumference = CIRCUMFERENCE;
  protected readonly radius = RADIUS;

  protected readonly member = computed(() => this.me()!.member);
  protected readonly tone = computed(() => ringTone(this.member().state));
  /** Stroke offset of the ring: the part of the current period already used is left empty. */
  protected readonly offset = computed(() => CIRCUMFERENCE * (1 - ringProgress(this.member())));
  protected readonly daysLeft = computed(() => Math.max(0, this.member().remainingDays ?? 0));
  protected readonly expiredSince = computed(() => {
    const d = this.member().remainingDays;
    return d !== null && d < 0 ? -d : 0;
  });

  protected readonly next = signal<Session | null>(null);
  protected readonly upcoming = signal<SiteEvent[]>([]);
  protected readonly when = sessionWhen;

  constructor() {
    this.portal.refresh().catch(() => undefined);
    // the session is kept current by the portal stream; the schedule is loaded again with each change
    effect(() => {
      this.portal.changes();
      untracked(() =>
        this.portal
          .site()
          .then((d) => {
            const mine = d.sports.filter((s) => this.member().sportIds.includes(s.id));
            this.next.set(nextSession(sessions(mine)));
            this.upcoming.set(d.events);
          })
          .catch(() => undefined),
      );
    });
  }
}
