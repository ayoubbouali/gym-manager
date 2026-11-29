import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService } from '../core/api.service';
import { PhoneCountry } from '../core/models';
import { MyActivity, MySubscription, PortalMe, PortalQr } from './portal.models';
import { formatAmount } from '../core/format';
import { SiteData, SiteDataService } from '../site/site-data';

/** Session of the member area; the staff session is AuthService, the server never mixes them. */
@Injectable({ providedIn: 'root' })
export class PortalAuthService {
  private api = inject(ApiService);
  private router = inject(Router);
  private siteData = inject(SiteDataService);
  private siteLoad: Promise<SiteData> | null = null;
  private countriesLoad: Promise<PhoneCountry[]> | null = null;

  readonly me = signal<PortalMe | null>(null);
  private checked = false;

  /** Cache-busting suffix of the photo URL, bumped on each change. */
  private readonly photoVersion = signal(Date.now());
  readonly photoUrl = computed(() => (this.me()?.hasPhoto ? `/api/portal/photo?v=${this.photoVersion()}` : null));

  /** Restores the session once (on page load). */
  async ensureLoaded(): Promise<PortalMe | null> {
    if (!this.checked) {
      this.checked = true;
      try {
        this.me.set(await this.api.get<PortalMe>('/portal/me'));
      } catch {
        this.me.set(null);
      }
    }
    return this.me();
  }

  async refresh(): Promise<PortalMe> {
    const me = await this.api.get<PortalMe>('/portal/me');
    this.me.set(me);
    return me;
  }

  /** {@code country}: ISO code the typed number is read in. */
  async login(phone: string, country: string, password: string): Promise<PortalMe> {
    const me = await this.api.post<PortalMe>('/portal/login', { phone, country, password });
    this.me.set(me);
    this.checked = true;
    return me;
  }

  /** Countries of the sign-in phone field (public, loaded once). */
  phoneCountries(): Promise<PhoneCountry[]> {
    this.countriesLoad ??= this.api.get<PhoneCountry[]>('/public/phone-countries').catch((e) => {
      this.countriesLoad = null;
      throw e;
    });
    return this.countriesLoad;
  }

  async changePassword(currentPassword: string | null, newPassword: string): Promise<void> {
    this.me.set(await this.api.post<PortalMe>('/portal/change-password', { currentPassword, newPassword }));
  }

  /** Public club data (schedules, events, club phone), loaded once per visit; a failure is retried next time. */
  site(): Promise<SiteData> {
    this.siteLoad ??= this.siteData.load().catch((e) => {
      this.siteLoad = null;
      throw e;
    });
    return this.siteLoad;
  }

  subscriptions = () => this.api.get<MySubscription[]>('/portal/subscriptions');
  activities = () => this.api.get<MyActivity[]>('/portal/activities');
  /** A fresh token for the card's QR code, bound to this session. */
  qr = () => this.api.get<PortalQr>('/portal/qr');

  async uploadPhoto(file: File): Promise<void> {
    this.me.set(await this.api.upload<PortalMe>('/portal/photo', file));
    this.photoVersion.set(Date.now());
  }

  async deletePhoto(): Promise<void> {
    this.me.set(await this.api.delete<PortalMe>('/portal/photo'));
  }

  async logout(): Promise<void> {
    try {
      await this.api.post('/portal/logout');
    } catch {
      // the session may already be gone
    } finally {
      this.clear();
      this.router.navigateByUrl('/connexion');
    }
  }

  /** Called on 401: local state is dropped. */
  clear(): void {
    this.me.set(null);
  }

  /** "1 234,50 DH" in the club's currency. */
  money(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    return `${formatAmount(value)} ${this.me()?.currency ?? ''}`.trim();
  }
}
