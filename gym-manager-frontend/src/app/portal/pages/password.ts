import { Component, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { errorMessage } from '../../core/notify.service';
import { PortalAuthService } from '../portal-auth.service';
import { PortalTheme } from '../portal-theme';

/** Password choice, required after signing in with a temporary code. */
@Component({
  selector: 'gm-portal-password',
  imports: [FormsModule],
  template: `
    <div class="p-auth">
      <div class="p-auth-glow" aria-hidden="true"></div>
      <form class="p-card p-auth-card" (ngSubmit)="submit()" aria-labelledby="pw-title">
        <p class="p-kicker">{{ portal.me()?.clubName }}</p>
        <h1 id="pw-title" class="p-title">Choisissez votre <span class="p-heat-text">mot de passe</span></h1>
        @if (forced()) {
          <p class="p-muted lead">Bienvenue {{ portal.me()?.firstName }} ! Ce mot de passe remplacera le code provisoire reçu par WhatsApp.</p>
        } @else {
          <label class="p-field"><span>Mot de passe actuel</span>
            <input type="password" name="current" [(ngModel)]="current" autocomplete="current-password" required />
          </label>
        }
        <label class="p-field"><span>Nouveau mot de passe</span>
          <input type="password" name="next" [(ngModel)]="next" autocomplete="new-password" required autofocus />
          <small>8 caractères minimum, avec au moins une lettre et un chiffre.</small>
        </label>
        <label class="p-field"><span>Confirmer le mot de passe</span>
          <input type="password" name="confirm" [(ngModel)]="confirm" autocomplete="new-password" required />
        </label>
        @if (error()) {<p class="p-error" role="alert">{{ error() }}</p>}
        <button class="p-btn p-btn-primary p-btn-block" type="submit" [disabled]="busy()">Enregistrer</button>
        <button class="p-btn p-btn-ghost p-btn-block second" type="button" (click)="forced() ? portal.logout() : router.navigateByUrl('/espace')">
          {{ forced() ? 'Se déconnecter' : 'Annuler' }}
        </button>
      </form>
    </div>
  `,
  styleUrls: ['../portal-base.scss', './auth.scss'],
  host: { class: 'gm-portal' },
  encapsulation: ViewEncapsulation.None,
})
export class PortalPasswordPage {
  protected readonly portal = inject(PortalAuthService);
  protected readonly router = inject(Router);
  protected readonly forced = computed(() => !!this.portal.me()?.mustChangePassword);
  protected current = '';
  protected next = '';
  protected confirm = '';
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  constructor() {
    inject(PortalTheme).apply();
  }

  async submit(): Promise<void> {
    if (this.next !== this.confirm) {
      this.error.set('Les deux mots de passe ne sont pas identiques.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      await this.portal.changePassword(this.forced() ? null : this.current, this.next);
      this.router.navigateByUrl('/espace');
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
