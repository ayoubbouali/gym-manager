import { Component, DOCUMENT, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { Reveal } from '../../site/motion';
import { DAYS, DAYS_SHORT, Session, SiteSport, hhmm, isLive, nextSession, now, sessionWhen, sessions } from '../../site/site-data';
import { PortalAuthService } from '../portal-auth.service';
import { weekDates, weekLayout } from './planning-week';

export type PlanningView = 'list' | 'week';
export const PLANNING_VIEW_KEY = 'gm-portal-planning-view';
/** Height of one hour in the week grid. */
const HOUR_PX = 56;

/** Weekly slots of the member's sports, from the public site data: as a list of days, or as a week grid. */
@Component({
  selector: 'gm-portal-planning',
  imports: [RouterLink, LucideAngularModule, Reveal],
  template: `
    <header class="head" reveal>
      <div>
        <p class="p-kicker">Mes sports</p>
        <h1 class="p-title">Mon planning</h1>
      </div>
      <div class="seg" role="tablist" aria-label="Affichage du planning" [class.right]="view() === 'week'">
        <span class="seg-thumb" aria-hidden="true"></span>
        <button type="button" role="tab" [attr.aria-selected]="view() === 'list'" (click)="show('list')">
          <lucide-icon name="menu" [size]="16" /> Liste
        </button>
        <button type="button" role="tab" [attr.aria-selected]="view() === 'week'" (click)="show('week')">
          <lucide-icon name="calendar-days" [size]="16" /> Semaine
        </button>
      </div>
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
      @if (!all().length) {
        <p class="p-card p-empty">{{ list.length ? 'Aucun créneau pour vos sports.' : 'Aucun sport sur votre abonnement.' }}</p>
      } @else if (view() === 'week') {
        @let w = layout();
        <section class="p-card wk" reveal [reveal]="80">
          <div class="wk-scroll" #scroller>
            <div class="wk-grid" [style.--body.px]="(w.to - w.from) / 60 * hourPx" [style.--hour.px]="hourPx">
              <div class="wk-corner"></div>
              @for (d of w.days; track d.day; let i = $index) {
                <div class="wk-head" [class.today]="d.day === clock().day" [attr.data-day]="d.day">
                  <small>{{ short[i] }}</small><b>{{ dates[i].getDate() }}</b>
                </div>
              }
              <div class="wk-axis" aria-hidden="true">
                @for (h of hours(); track h) {<span [style.top.px]="(h - w.from) / 60 * hourPx">{{ hhmm(h) }}</span>}
              </div>
              @for (d of w.days; track d.day; let i = $index) {
                <div class="wk-col" [class.today]="d.day === clock().day" [attr.aria-label]="days[i]">
                  @for (b of d.blocks; track $index) {
                    <button type="button" class="wk-ev" [style.--c]="b.session.sport.color" [style.--i]="i"
                            [style.top.px]="(b.session.start - w.from) / 60 * hourPx"
                            [style.height.px]="(b.session.end - b.session.start) / 60 * hourPx"
                            [style.left]="'calc(' + (b.lane / b.lanes) * 100 + '% + 3px)'"
                            [style.width]="'calc(' + 100 / b.lanes + '% - 6px)'"
                            [class.live]="live(b.session)" [class.done]="done(b.session)" [class.narrow]="b.lanes > 1" [class.on]="picked() === b.session"
                            [attr.aria-label]="b.session.sport.name + ', ' + days[i] + ' ' + hhmm(b.session.start) + ' à ' + hhmm(b.session.end)"
                            (click)="pick(b.session)">
                      <b>{{ b.session.sport.name }}</b>
                      <small>{{ hhmm(b.session.start) }}<span class="wk-end">–{{ hhmm(b.session.end) }}</span></small>
                    </button>
                  }
                  @if (d.day === clock().day && clock().min >= w.from && clock().min <= w.to) {
                    <i class="wk-now" [style.top.px]="(clock().min - w.from) / 60 * hourPx" aria-hidden="true"></i>
                  }
                </div>
              }
            </div>
          </div>
        </section>
        @if (picked(); as s) {
          <section class="p-card wk-detail" [style.--c]="s.sport.color">
            <span class="dot"></span>
            <span class="p-grow">
              <b>{{ s.sport.name }}</b>
              <span class="p-muted">{{ days[s.day - 1] }} · {{ hhmm(s.start) }} – {{ hhmm(s.end) }}</span>
              @if (s.sport.coaches.length) {
                <span class="p-small coaches"><lucide-icon name="users" [size]="14" /> {{ s.sport.coaches.join(', ') }}</span>
              }
            </span>
            <button type="button" class="close" aria-label="Fermer" (click)="picked.set(null)"><lucide-icon name="x" [size]="18" /></button>
          </section>
        }
        <div class="legend">
          @for (sp of list; track sp.id) {<span class="p-sport" [style.--c]="sp.color">{{ sp.name }}</span>}
        </div>
      } @else {
        @for (d of week(); track d.day; let i = $index) {
          <section class="p-card day" [class.today]="d.day === clock().day" reveal [reveal]="80 + i * 40">
            <h2>{{ d.label }} @if (d.day === clock().day) {<span class="p-pill plain">aujourd’hui</span>}</h2>
            <ul>
              @for (s of d.sessions; track $index) {
                <li [class.live]="live(s)">
                  <span class="time">{{ hhmm(s.start) }}<small>{{ hhmm(s.end) }}</small></span>
                  <span class="p-sport" [style.--c]="s.sport.color">{{ s.sport.name }}</span>
                </li>
              }
            </ul>
          </section>
        }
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
  private readonly doc = inject(DOCUMENT);
  protected readonly sports = signal<SiteSport[] | null>(null);
  protected readonly failed = signal(false);
  protected readonly view = signal<PlanningView>(readView(this.doc));
  protected readonly picked = signal<Session | null>(null);
  /** Day and minute, moved every minute: the "now" line and the live session follow it. */
  protected readonly clock = signal(now());
  protected readonly hhmm = hhmm;
  protected readonly when = sessionWhen;
  protected readonly days = DAYS;
  protected readonly short = DAYS_SHORT;
  protected readonly dates = weekDates();
  protected readonly hourPx = HOUR_PX;
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly injector = inject(Injector);

  protected readonly all = computed(() => sessions(this.sports() ?? []));
  protected readonly next = computed(() => nextSession(this.all(), this.clock()));
  protected readonly layout = computed(() => weekLayout(this.all()));
  protected readonly hours = computed(() => {
    const { from, to } = this.layout();
    return Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from + i * 60);
  });
  /** Days with at least one slot, starting from today. */
  protected readonly week = computed(() => {
    const today = this.clock().day;
    return [0, 1, 2, 3, 4, 5, 6]
      .map((i) => ((today - 1 + i) % 7) + 1)
      .map((day) => ({ day, label: DAYS[day - 1], sessions: this.all().filter((s) => s.day === day) }))
      .filter((d) => d.sessions.length);
  });

  constructor() {
    // loaded again each time the club changes the schedule or the member's sports
    effect(() => {
      this.portal.changes();
      untracked(() => {
        const ids = this.portal.me()?.member.sportIds ?? [];
        this.portal.site().then(
          (d) => {
            this.sports.set(d.sports.filter((s) => ids.includes(s.id)));
            this.failed.set(false);
          },
          () => this.failed.set(!this.sports()),
        );
      });
    });
    const tick = setInterval(() => this.clock.set(now()), 60_000);
    inject(DestroyRef).onDestroy(() => clearInterval(tick));
    // on a phone the grid scrolls sideways: today comes into view
    effect(() => {
      if (this.view() === 'week' && this.sports()) untracked(() => afterNextRender(() => this.centerToday(), { injector: this.injector }));
    });
  }

  protected live(s: Session): boolean {
    return isLive(s, this.clock());
  }

  /** Earlier this week: dimmed. */
  protected done(s: Session): boolean {
    const c = this.clock();
    return s.day < c.day || (s.day === c.day && s.end <= c.min);
  }

  protected show(view: PlanningView): void {
    this.view.set(view);
    this.picked.set(null);
    try {
      this.doc.defaultView?.localStorage.setItem(PLANNING_VIEW_KEY, view);
    } catch {
      // private browsing: the choice lasts for the visit
    }
  }

  protected pick(s: Session): void {
    this.picked.set(this.picked() === s ? null : s);
  }

  private centerToday(): void {
    const box = this.scroller()?.nativeElement;
    const head = box?.querySelector<HTMLElement>(`.wk-head[data-day="${this.clock().day}"]`);
    if (!box || !head || box.scrollWidth <= box.clientWidth) return;
    box.scrollLeft = head.offsetLeft - (box.clientWidth - head.offsetWidth) / 2;
  }
}

function readView(doc: Document): PlanningView {
  try {
    return doc.defaultView?.localStorage.getItem(PLANNING_VIEW_KEY) === 'week' ? 'week' : 'list';
  } catch {
    return 'list';
  }
}
