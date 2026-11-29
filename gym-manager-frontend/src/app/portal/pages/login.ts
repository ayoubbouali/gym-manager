import { Component, ViewEncapsulation, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { errorMessage } from '../../core/notify.service';
import { logoUrl } from '../../site/site-data';
import { PortalAuthService } from '../portal-auth.service';
import { PortalPhoneField } from '../portal-phone-field';
import { isValidPhone } from '../../shared/phone-input';
import { PortalTheme } from '../portal-theme';

/**
 * Member sign-in (/connexion): phone and password, or the temporary code received by WhatsApp. A sign-in refused
 * because the account is registered on another device shows a dedicated screen: the club has to approve this one.
 */
@Component({
  selector: 'gm-portal-login',
  imports: [FormsModule, RouterLink, LucideAngularModule, PortalPhoneField],
  template: `
    <div class="p-auth">
      <div class="p-auth-glow" aria-hidden="true"></div>
      @if (approval()) {
        <section class="p-card p-auth-card device-refused" aria-labelledby="device-title">
          <span class="device-icon" aria-hidden="true"><lucide-icon name="smartphone" [size]="28" /></span>
          <h1 id="device-title" class="p-title">Nouvel appareil</h1>
          <p class="lead" role="alert">{{ approval() }}</p>
          <p class="p-muted p-small">
            Une fois l’appareil autorisé par le club, connectez-vous à nouveau depuis ce même navigateur.
          </p>
          <button type="button" class="p-btn p-btn-primary p-btn-block second" (click)="approval.set('')">Revenir à la connexion</button>
          <a class="back" routerLink="/">← Retour au site du club</a>
        </section>
      } @else {
        <form class="p-card p-auth-card" (ngSubmit)="submit()" aria-labelledby="login-title">
          <a class="p-auth-logo-link" routerLink="/" aria-label="Retour au site du club">
            <img class="p-auth-logo" [src]="logo()" alt="" />
          </a>
          <p class="p-kicker">{{ clubName() }}</p>
          <h1 id="login-title" class="p-title">Espace <span class="p-heat-text">adhérent</span></h1>
          <p class="p-muted lead">Suivez votre abonnement, vos paiements et votre planning.</p>
          @if (replaced()) {
            <p class="p-notice" role="status">Vous avez été déconnecté : votre compte est maintenant utilisé sur un autre appareil.</p>
          }
          <div class="p-field">
            <label for="login-phone">Numéro de téléphone</label>
            <gm-portal-phone inputId="login-phone" [(number)]="phone" [(country)]="country" />
          </div>
          <label class="p-field"><span>Mot de passe ou code provisoire</span>
            <span class="p-input-wrap">
              <input name="password" [type]="show() ? 'text' : 'password'" autocomplete="current-password" [(ngModel)]="password" required />
              <button type="button" class="p-eye" (click)="show.set(!show())" [attr.aria-label]="show() ? 'Masquer le mot de passe' : 'Afficher le mot de passe'">
                <lucide-icon [name]="show() ? 'eye-off' : 'eye'" [size]="18" />
              </button>
            </span>
          </label>
          @if (error()) {<p class="p-error" role="alert">{{ error() }}</p>}
          <button class="p-btn p-btn-primary p-btn-block" type="submit" [disabled]="busy()">Se connecter</button>
          <p class="p-muted p-small help">
            Pas encore d’accès ? Demandez-le à l’accueil du club : vous recevrez un code provisoire par WhatsApp.
            Mot de passe oublié ? L’accueil peut vous renvoyer un code.
          </p>
          <a class="back" routerLink="/">← Retour au site du club</a>
        </form>
      }
    </div>
  `,
  styleUrls: ['../portal-base.scss', './auth.scss'],
  host: { class: 'gm-portal' },
  encapsulation: ViewEncapsulation.None,
})
export class PortalLoginPage {
  private readonly portal = inject(PortalAuthService);
  private readonly router = inject(Router);
  /** Sent here because a sign-in on another device closed this session. */
  protected readonly replaced = signal(inject(ActivatedRoute).snapshot.queryParamMap.get('raison') === 'autre-appareil');
  /** The server's explanation when this device must be approved by the club; empty otherwise. */
  protected readonly approval = signal('');
  protected phone = '';
  protected country = 'MA';
  protected password = '';
  protected readonly show = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly clubName = signal('');
  protected readonly logo = signal('/brand/logo.png');

  constructor() {
    inject(PortalTheme).apply();
    this.portal.site().then(
      (d) => {
        this.clubName.set(d.club.name);
        this.logo.set(logoUrl(d.club));
      },
      () => undefined,
    );
    // already signed in: straight to the member area
    this.portal.ensureLoaded().then((me) => {
      if (me) this.router.navigateByUrl(me.mustChangePassword ? '/espace/mot-de-passe' : '/espace');
    });
  }

  async submit(): Promise<void> {
    if (!this.phone.trim() || !this.password) {
      this.error.set('Saisissez votre numéro de téléphone et votre mot de passe.');
      return;
    }
    if (!isValidPhone(this.phone, this.country)) {
      this.error.set('Numéro de téléphone invalide pour le pays choisi.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    this.replaced.set(false);
    try {
      const me = await this.portal.login(this.phone.trim(), this.country, this.password);
      this.router.navigateByUrl(me.mustChangePassword ? '/espace/mot-de-passe' : '/espace');
    } catch (e) {
      if (e instanceof HttpErrorResponse && e.status === 403 && e.error?.code === 'DEVICE_APPROVAL_REQUIRED') {
        this.password = '';
        this.approval.set(errorMessage(e));
        return;
      }
      this.error.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
