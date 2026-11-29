import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { Reveal } from '../../site/motion';
import { DAYS, Session, SiteSport, hhmm, isLive, nextSession, now, sessionWhen, sessions } from '../../site/site-data';
import { PortalAuthService } from '../portal-auth.service';

/** Weekly slots of the member's sports, from the public site data. */
@Component({
  selector: 'gm-portal-planning',
  imports: [RouterLink, LucideAngularModule, Reveal],
  template: `
    <header reveal>
      <p class="p-kicker">Mes sports</p>
      <h1 class="p-title">Mon planning</h1>
    </header>
    @if (sports(); as list) {
      @if (next(); as n) {
        <section class="p-card next" reveal [reveal]="60">
          <span class="dot" [style.--c]="n.sport.color"></span>
          <span class="p-grow">
            <small>{{ live(n) ? 'En ce moment' : 'Prochaine séance' }}</small>
            <b>{{ n.sport.name }}</b>
            <span class="p-muted">{{ when(n) }} – {{ hhmm(n.end) }}</span>
          </span>
        </section>
      }
      @for (d of week(); track d.day; let i = $index) {
        <section class="p-card day" [class.today]="d.day === today" reveal [reveal]="80 + i * 40">
          <h2>{{ d.label }} @if (d.day === today) {<span class="p-pill plain">aujourd’hui</span>}</h2>
          <ul>
            @for (s of d.sessions; track $index) {
              <li [class.live]="live(s)">
                <span class="time">{{ hhmm(s.start) }}<small>{{ hhmm(s.end) }}</small></span>
                <span class="p-sport" [style.--c]="s.sport.color">{{ s.sport.name }}</span>
              </li>
            }
          </ul>
        </section>
      } @empty {
        <p class="p-card p-empty">{{ list.length ? 'Aucun créneau pour vos sports.' : 'Aucun sport sur votre abonnement.' }}</p>
      }
      <a class="p-btn p-btn-ghost p-btn-block" routerLink="/espace/activites"><lucide-icon name="sparkles" [size]="18" /> Voir les activités du club</a>
    } @else if (failed()) {
      <p class="p-card p-empty">Impossible de charger le planning.</p>
    } @else {
      <p class="p-empty">Chargement…</p>
    }
  `,
  styleUrl: './planning.scss',
})
export class PortalPlanningPage {
  private readonly portal = inject(PortalAuthService);
  protected readonly sports = signal<SiteSport[] | null>(null);
  protected readonly failed = signal(false);
  protected readonly today = now().day;
  protected readonly hhmm = hhmm;
  protected readonly when = sessionWhen;
  protected readonly live = (s: Session) => isLive(s);

  private readonly all = computed(() => sessions(this.sports() ?? []));
  protected readonly next = computed(() => nextSession(this.all()));
  /** Days with at least one slot, starting from today. */
  protected readonly week = computed(() =>
    [0, 1, 2, 3, 4, 5, 6]
      .map((i) => ((this.today - 1 + i) % 7) + 1)
      .map((day) => ({ day, label: DAYS[day - 1], sessions: this.all().filter((s) => s.day === day) }))
      .filter((d) => d.sessions.length),
  );

  constructor() {
    const ids = this.portal.me()?.member.sportIds ?? [];
    this.portal.site().then(
      (d) => this.sports.set(d.sports.filter((s) => ids.includes(s.id))),
      () => this.failed.set(true),
    );
  }
}
