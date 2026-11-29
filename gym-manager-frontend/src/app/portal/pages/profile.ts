import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { FrDateTimePipe } from '../../core/format';
import { errorMessage } from '../../core/notify.service';
import { Reveal } from '../../site/motion';
import { PortalAuthService } from '../portal-auth.service';
import { PortalTheme } from '../portal-theme';

/** Photo, phone shown to the club, registered device, password, theme and sign-out. */
@Component({
  selector: 'gm-portal-profile',
  imports: [FormsModule, LucideAngularModule, Reveal, FrDateTimePipe],
  template: `
    @if (portal.me(); as m) {
      <section class="p-card id" reveal>
        @if (portal.photoUrl(); as src) {
          <img class="avatar" [src]="src" [alt]="'Photo de ' + m.firstName" />
        } @else {
          <span class="avatar initials" aria-hidden="true">{{ m.firstName.charAt(0) }}{{ m.lastName.charAt(0) }}</span>
        }
        <div class="p-grow">
          <h1>{{ m.firstName }} {{ m.lastName }}</h1>
          <p class="p-muted">Adhérent {{ m.code }}</p>
          <div class="photo-actions">
            <label class="p-btn p-btn-ghost p-btn-sm">
              <lucide-icon name="camera" [size]="16" /> {{ m.hasPhoto ? 'Changer' : 'Ajouter une photo' }}
              <input type="file" accept="image/jpeg,image/png" class="sr-only" (change)="upload($event)" />
            </label>
            @if (m.hasPhoto) {<button type="button" class="p-btn p-btn-danger p-btn-sm" (click)="removePhoto()">Retirer</button>}
          </div>
          @if (photoError()) {<p class="p-error" role="alert">{{ photoError() }}</p>}
        </div>
      </section>

      <section class="p-card" reveal [reveal]="60">
        <div class="p-card-head"><lucide-icon name="phone" [size]="18" /><h2>Téléphone</h2></div>
        <p class="phone">{{ m.phone }}</p>
        <p class="p-muted p-small">C’est votre identifiant de connexion. Pour le changer, adressez-vous à l’accueil du club.</p>
      </section>

      @if (m.device; as d) {
        <section class="p-card device" reveal [reveal]="90">
          <div class="p-card-head"><lucide-icon name="smartphone" [size]="18" /><h2>Mon appareil</h2></div>
          <p class="device-label">{{ d.label }}</p>
          <p class="p-muted p-small">Enregistré le {{ d.since | frDateTime }}</p>
          <p class="changes">
            @if (d.changesLeft > 0) {
              {{ d.changesLeft }} changement d’appareil possible sans passer par l’accueil.
            } @else {
              Changement d’appareil utilisé : pour vous connecter depuis un autre appareil, l’accueil du club devra l’autoriser.
            }
          </p>
          <p class="p-muted p-small">
            Votre compte ne s’ouvre que sur un appareil à la fois. Un autre navigateur, la navigation privée ou des données
            de navigation effacées comptent comme un nouvel appareil.
          </p>
        </section>
      }

      <form class="p-card" (ngSubmit)="changePassword()" reveal [reveal]="120">
        <div class="p-card-head"><lucide-icon name="key-round" [size]="18" /><h2>Mot de passe</h2></div>
        <label class="p-field"><span>Mot de passe actuel</span>
          <input type="password" name="current" [(ngModel)]="current" autocomplete="current-password" required />
        </label>
        <label class="p-field"><span>Nouveau mot de passe</span>
          <input type="password" name="next" [(ngModel)]="next" autocomplete="new-password" required />
          <small>8 caractères minimum, avec au moins une lettre et un chiffre.</small>
        </label>
        <label class="p-field"><span>Confirmer</span>
          <input type="password" name="confirm" [(ngModel)]="confirm" autocomplete="new-password" required />
        </label>
        @if (pwError()) {<p class="p-error" role="alert">{{ pwError() }}</p>}
        @if (pwDone()) {<p class="done" role="status">Mot de passe modifié.</p>}
        <button class="p-btn p-btn-primary p-btn-block" type="submit" [disabled]="busy()">Enregistrer</button>
      </form>

      <section class="p-card settings" reveal [reveal]="180">
        <button type="button" class="row" (click)="theme.toggle()" role="switch" [attr.aria-checked]="theme.dark()">
          <lucide-icon [name]="theme.dark() ? 'moon' : 'sun'" [size]="18" />
          <span class="p-grow">Thème sombre</span>
          <span class="switch" [class.on]="theme.dark()"></span>
        </button>
        <button type="button" class="row danger" (click)="portal.logout()">
          <lucide-icon name="log-out" [size]="18" /><span class="p-grow">Se déconnecter</span>
        </button>
      </section>
    }
  `,
  styleUrl: './profile.scss',
})
export class PortalProfilePage {
  protected readonly portal = inject(PortalAuthService);
  protected readonly theme = inject(PortalTheme);
  protected current = '';
  protected next = '';
  protected confirm = '';
  protected readonly busy = signal(false);
  protected readonly pwError = signal('');
  protected readonly pwDone = signal(false);
  protected readonly photoError = signal('');

  async changePassword(): Promise<void> {
    this.pwDone.set(false);
    if (this.next !== this.confirm) {
      this.pwError.set('Les deux nouveaux mots de passe ne sont pas identiques.');
      return;
    }
    this.busy.set(true);
    this.pwError.set('');
    try {
      await this.portal.changePassword(this.current, this.next);
      this.current = this.next = this.confirm = '';
      this.pwDone.set(true);
    } catch (e) {
      this.pwError.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  async upload(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.photoError.set('');
    if (!['image/jpeg', 'image/png'].includes(file.type)) return this.photoError.set('Format non accepté : JPG ou PNG uniquement.');
    if (file.size > 2 * 1024 * 1024) return this.photoError.set('Fichier trop volumineux (2 Mo maximum).');
    try {
      await this.portal.uploadPhoto(file);
    } catch (e) {
      this.photoError.set(errorMessage(e));
    }
  }

  async removePhoto(): Promise<void> {
    try {
      await this.portal.deletePhoto();
    } catch (e) {
      this.photoError.set(errorMessage(e));
    }
  }
}
