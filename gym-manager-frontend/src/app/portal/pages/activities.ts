import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { FrDateTimePipe, formatDateTime } from '../../core/format';
import { Reveal } from '../../site/motion';
import { SiteClub, SiteEvent, whatsapp } from '../../site/site-data';
import { PortalAuthService } from '../portal-auth.service';
import { MyActivity } from '../portal.models';

/**
 * Upcoming club events and the member's registrations. Registering stays with the club (the price and the
 * manager's share depend on the registrations): "Je participe" only sends a WhatsApp request.
 */
@Component({
  selector: 'gm-portal-activities',
  imports: [LucideAngularModule, FrDateTimePipe, Reveal],
  template: `
    <header reveal>
      <p class="p-kicker">Le club</p>
      <h1 class="p-title">Activités</h1>
    </header>
    @if (events(); as list) {
      @for (e of list; track e.id; let i = $index) {
        <section class="p-card event" reveal [reveal]="i * 50">
          <div class="date"><b>{{ e.startsAt.slice(8, 10) }}</b><small>{{ month(e.startsAt) }}</small></div>
          <div class="p-grow body">
            <h2>{{ e.name }}</h2>
            <p class="p-muted p-small">
              <lucide-icon name="clock" [size]="14" /> {{ e.startsAt | frDateTime }}
              @if (e.location) {· <lucide-icon name="map-pin" [size]="14" /> {{ e.location }}}
            </p>
            @if (e.description) {<p class="desc">{{ e.description }}</p>}
            <div class="foot">
              <span class="price">{{ e.price > 0 ? portal.money(e.price) : 'Gratuite' }}</span>
              @if (e.remainingPlaces !== null && !e.full) {<span class="p-muted p-small">{{ e.remainingPlaces }} place(s)</span>}
              <span class="p-grow"></span>
              @if (registered().has(e.id)) {
                <span class="p-pill ok">Inscrit</span>
              } @else if (e.full) {
                <span class="p-pill plain">Complet</span>
              } @else if (join(e); as href) {
                <a class="p-btn p-btn-wa p-btn-sm" [href]="href" target="_blank" rel="noopener">
                  <lucide-icon name="message-circle" [size]="16" /> Je participe
                </a>
              }
            </div>
          </div>
        </section>
      } @empty {
        <p class="p-card p-empty">Aucune activité à venir pour le moment.</p>
      }
    } @else if (failed()) {
      <p class="p-card p-empty">Impossible de charger les activités.</p>
    } @else {
      <p class="p-empty">Chargement…</p>
    }

    @if (past().length) {
      <section class="p-card" reveal>
        <div class="p-card-head"><h2>Mes participations passées</h2></div>
        <ul class="past">
          @for (a of past(); track a.id) {
            <li><b>{{ a.name }}</b><small class="p-muted">{{ a.startsAt | frDateTime }}</small></li>
          }
        </ul>
      </section>
    }
  `,
  styleUrl: './activities.scss',
})
export class PortalActivitiesPage {
  protected readonly portal = inject(PortalAuthService);
  protected readonly events = signal<SiteEvent[] | null>(null);
  protected readonly failed = signal(false);
  private readonly club = signal<SiteClub | undefined>(undefined);
  private readonly mine = signal<MyActivity[]>([]);
  protected readonly registered = computed(() => new Set(this.mine().map((a) => a.id)));
  protected readonly past = computed(() => this.mine().filter((a) => a.past));

  constructor() {
    // loaded again each time the club changes something (an activity, a registration)
    effect(() => {
      this.portal.changes();
      untracked(() => {
        this.portal.site().then(
          (d) => {
            this.club.set(d.club);
            this.events.set(d.events);
            this.failed.set(false);
          },
          () => this.failed.set(!this.events()),
        );
        this.portal.activities().then((a) => this.mine.set(a), () => undefined);
      });
    });
  }

  protected join(e: SiteEvent): string | null {
    const m = this.portal.me();
    if (!m) return null;
    return whatsapp(this.club(), `Bonjour, je suis ${m.firstName} ${m.lastName} (adhérent ${m.code}). `
      + `Je souhaite participer à « ${e.name} » du ${formatDateTime(e.startsAt)}.`);
  }

  protected month(iso: string): string {
    return new Date(iso).toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '');
  }
}
