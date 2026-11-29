import { Component, ViewEncapsulation, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { PortalAuthService } from './portal-auth.service';
import { PortalTheme } from './portal-theme';

interface Tab {
  path: string;
  label: string;
  icon: string;
  /** Shown in the bottom bar on phones; the side rail shows every entry. */
  tab: boolean;
}

/** Member area frame: bottom tab bar on phones, side rail from 900 px. */
@Component({
  selector: 'gm-portal-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, LucideAngularModule],
  template: `
    <a class="p-skip" href="#p-main">Aller au contenu</a>
    <aside class="p-rail" aria-label="Espace adhérent">
      <div class="p-brand">
        <span class="p-brand-mark" aria-hidden="true">{{ initial() }}</span>
        <span><b>{{ portal.me()?.clubName }}</b><small>Espace adhérent</small></span>
      </div>
      <nav>
        @for (t of tabs; track t.path) {
          <a [routerLink]="t.path" routerLinkActive="on" [routerLinkActiveOptions]="{ exact: t.path === '/espace' }">
            <lucide-icon [name]="t.icon" [size]="20" />{{ t.label }}
          </a>
        }
      </nav>
      <span class="p-grow"></span>
      <button type="button" class="p-rail-btn" (click)="theme.toggle()">
        <lucide-icon [name]="theme.dark() ? 'sun' : 'moon'" [size]="18" />{{ theme.dark() ? 'Thème clair' : 'Thème sombre' }}
      </button>
      <button type="button" class="p-rail-btn" (click)="portal.logout()"><lucide-icon name="log-out" [size]="18" />Se déconnecter</button>
    </aside>

    <header class="p-top">
      <span class="p-brand-mark" aria-hidden="true">{{ initial() }}</span>
      <b class="p-grow">{{ portal.me()?.clubName }}</b>
      <button type="button" class="p-icon-btn" (click)="theme.toggle()"
        [attr.aria-label]="theme.dark() ? 'Activer le thème clair' : 'Activer le thème sombre'">
        <lucide-icon [name]="theme.dark() ? 'sun' : 'moon'" [size]="20" />
      </button>
    </header>

    <main id="p-main" class="p-main" tabindex="-1"><router-outlet /></main>

    <nav class="p-tabs" aria-label="Espace adhérent">
      @for (t of tabs; track t.path) {
        @if (t.tab) {
          <a [routerLink]="t.path" routerLinkActive="on" [routerLinkActiveOptions]="{ exact: t.path === '/espace' }"
            #rla="routerLinkActive" [attr.aria-current]="rla.isActive ? 'page' : null">
            <lucide-icon [name]="t.icon" [size]="22" /><span>{{ t.label }}</span>
          </a>
        }
      }
    </nav>
  `,
  styleUrls: ['./portal-base.scss', './portal-shell.scss'],
  host: { class: 'gm-portal' },
  // The base styles are shared by the member area pages; everything is scoped under .gm-portal.
  encapsulation: ViewEncapsulation.None,
})
export class PortalShell {
  protected readonly portal = inject(PortalAuthService);
  protected readonly theme = inject(PortalTheme);
  protected readonly tabs: Tab[] = [
    { path: '/espace', label: 'Accueil', icon: 'house', tab: true },
    { path: '/espace/abonnements', label: 'Abonnements', icon: 'receipt', tab: true },
    { path: '/espace/carte', label: 'Carte', icon: 'id-card', tab: true },
    { path: '/espace/planning', label: 'Planning', icon: 'calendar-days', tab: true },
    { path: '/espace/activites', label: 'Activités', icon: 'sparkles', tab: false },
    { path: '/espace/profil', label: 'Profil', icon: 'user-round', tab: true },
  ];

  constructor() {
    this.theme.apply();
  }

  protected initial(): string {
    return (this.portal.me()?.clubName ?? 'C').trim().charAt(0).toUpperCase();
  }
}
