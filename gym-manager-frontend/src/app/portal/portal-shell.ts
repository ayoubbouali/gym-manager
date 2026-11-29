import { Component, ViewEncapsulation, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { logoUrl } from '../site/site-data';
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
      <a class="p-brand" routerLink="/espace" [attr.aria-label]="(portal.me()?.clubName ?? 'Club') + ', accueil de l’espace adhérent'">
        <img class="p-brand-logo" [src]="logo()" alt="" />
        <small>Espace adhérent</small>
      </a>
      <nav>
        @for (t of tabs; track t.path) {
          <a [routerLink]="t.path" routerLinkActive="on" [routerLinkActiveOptions]="{ exact: t.path === '/espace' }">
            <lucide-icon [name]="t.icon" [size]="20" />{{ t.label }}
          </a>
        }
      </nav>
      <span class="p-grow"></span>
      @if (portal.me(); as m) {
        <a class="p-me" routerLink="/espace/profil" routerLinkActive="on" aria-label="Mon profil">
          @if (portal.photoUrl(); as src) {
            <img class="p-avatar" [src]="src" alt="" />
          } @else {
            <span class="p-avatar initials" aria-hidden="true">{{ m.firstName.charAt(0) }}{{ m.lastName.charAt(0) }}</span>
          }
          <span class="p-me-text"><b>{{ m.firstName }} {{ m.lastName }}</b><small>{{ m.code }}</small></span>
        </a>
      }
      <button type="button" class="p-rail-btn" (click)="theme.toggle()">
        <lucide-icon [name]="theme.dark() ? 'sun' : 'moon'" [size]="18" />{{ theme.dark() ? 'Thème clair' : 'Thème sombre' }}
      </button>
      <button type="button" class="p-rail-btn" (click)="portal.logout()"><lucide-icon name="log-out" [size]="18" />Se déconnecter</button>
    </aside>

    <header class="p-top">
      <a class="p-top-brand p-grow" routerLink="/espace" [attr.aria-label]="(portal.me()?.clubName ?? 'Club') + ', accueil de l’espace adhérent'">
        <img class="p-top-logo" [src]="logo()" alt="" />
        <b>{{ portal.me()?.clubName }}</b>
      </a>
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

  /** The club's logo, the default one until the club data is loaded. */
  protected readonly logo = signal(logoUrl(undefined));

  constructor() {
    this.theme.apply();
    this.portal.site().then(
      (d) => this.logo.set(logoUrl(d.club)),
      () => undefined,
    );
  }
}
