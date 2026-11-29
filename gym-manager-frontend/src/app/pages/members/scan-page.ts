import { Component, effect, inject, input, signal, untracked } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Router, RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { MemberView } from '../../core/models';
import { apiError } from '../../core/notify.service';
import { ScanVerdict } from './scan-verdict';

/** Target of the member card's QR code: the server checks the token, the verdict shows, then the member's card opens. */
@Component({
  selector: 'app-scan-page',
  imports: [RouterLink, MatButtonModule, LucideAngularModule, ScanVerdict],
  template: `
    @if (member(); as m) {
      <app-scan-verdict [member]="m" (dismissed)="openCard(m.code)" (openCard)="openCard($event)" />
    } @else if (error(); as message) {
      <div class="card empty-state">
        <lucide-icon name="triangle-alert" [size]="40" />
        <h2>QR code refusé</h2>
        <p class="muted">{{ message }}</p>
        @if (canList) {
          <a mat-flat-button routerLink="/adherents">Liste des adhérents</a>
        } @else {
          <a mat-flat-button routerLink="/fiche">Rechercher un adhérent</a>
        }
      </div>
    } @else {
      <div class="card empty-state">
        <lucide-icon name="qr-code" [size]="40" />
        <p class="muted">Vérification du QR code…</p>
      </div>
    }
  `,
})
export class ScanPage {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  /** The list needs MEMBERS; a MEMBER_CARD-only user is sent to the member search instead. */
  protected readonly canList = inject(AuthService).can('MEMBERS');
  readonly token = input.required<string>();
  protected readonly error = signal<string | null>(null);
  protected readonly member = signal<MemberView | null>(null);

  constructor() {
    effect(() => {
      const token = this.token();
      untracked(() => void this.check(token));
    });
  }

  private async check(token: string): Promise<void> {
    this.error.set(null);
    this.member.set(null);
    try {
      this.member.set((await this.api.scanMember(token)).member);
    } catch (e) {
      this.error.set(apiError(e)?.message ?? 'Impossible de vérifier ce QR code : vérifiez votre connexion.');
    }
  }

  protected openCard(code: string): void {
    this.router.navigate(['/fiche', code], { replaceUrl: true }).catch(() => undefined);
  }
}
