import { HttpErrorResponse } from '@angular/common/http';
import { Component, DOCUMENT, DestroyRef, ElementRef, InjectionToken, afterNextRender, inject, signal, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { ApiService } from '../../core/api.service';
import { MemberView } from '../../core/models';
import { apiError } from '../../core/notify.service';
import { ScanVerdict, scanVerdict } from './scan-verdict';

/** Token carried by a member card QR code (`<origin>/scan/<token>`), or null for any other content or site. */
export function tokenFromQr(text: string, origin: string): string | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  const match = /^\/scan\/([^/]+)\/?$/.exec(url.pathname);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]) || null;
  } catch {
    return null;
  }
}

export const NOT_A_CARD = 'Ce QR code n’est pas une carte de membre du club.';
export const NO_CAMERA = 'Aucune caméra disponible sur cet appareil.';
export const READER_FAILED = 'Impossible de charger le lecteur : vérifiez votre connexion.';

/** Message shown when the camera cannot be opened; `error` is null when the browser has no camera API at all. */
export function cameraProblem(error: unknown, secure: boolean): string {
  if (!secure) return 'La caméra n’est accessible que sur une page sécurisée : ouvrez l’application par son adresse https.';
  const name = error instanceof Error || (error && typeof error === 'object' && 'name' in error) ? (error as { name: string }).name : null;
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Accès à la caméra refusé : autorisez la caméra pour ce site dans les réglages du navigateur, puis réessayez.';
    case 'NotReadableError':
    case 'AbortError':
      return 'La caméra est déjà utilisée par une autre application : fermez-la, puis réessayez.';
    case null:
    case 'NotFoundError':
    case 'OverconstrainedError':
      return NO_CAMERA;
    default:
      return 'Impossible d’ouvrir la caméra.';
  }
}

export interface Camera {
  /** HTTPS or localhost: browsers only expose the camera there. */
  secure: boolean;
  media: Pick<MediaDevices, 'getUserMedia' | 'enumerateDevices'> | null;
}

/** Camera access; replaced in the specs. */
export const CAMERA = new InjectionToken<Camera>('CAMERA', {
  factory: () => {
    const win = inject(DOCUMENT).defaultView;
    return { secure: win?.isSecureContext ?? false, media: win?.navigator.mediaDevices ?? null };
  },
});

/** Reads the QR code in the current video frame, or null. */
export type QrReader = (video: HTMLVideoElement) => string | null;

/** Loads the decoder (jsqr is only fetched by this page); replaced in the specs, where there is no canvas. */
export const QR_READER = new InjectionToken<() => Promise<QrReader>>('QR_READER', {
  factory: () => {
    const doc = inject(DOCUMENT);
    return async () => {
      const mod = (await import('jsqr')) as unknown as { default: unknown };
      const jsQR = (typeof mod.default === 'function' ? mod.default : (mod.default as { default: unknown }).default) as typeof import('jsqr').default;
      const canvas = doc.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      return (video) => {
        const w = video.videoWidth;
        const h = video.videoHeight;
        if (!ctx || !w || !h) return null;
        // a smaller frame decodes faster and still reads a card held in the aiming frame
        const scale = Math.min(1, MAX_FRAME / Math.max(w, h));
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        return jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data ?? null;
      };
    };
  },
});

const MAX_FRAME = 720;
/** About 6 frames per second. */
const FRAME_MS = 166;
/** How long a notice stays on screen; the same content is not sent again meanwhile. */
const NOTICE_MS = 3000;
/** How long a verdict stays before the scanner resumes: a refusal is left longer, the desk has to act on it. */
export const GRANTED_MS = 3500;
export const REFUSED_MS = 6000;

/** Verdict on screen: the member of a valid card, or why the QR code was refused. */
type Verdict = { member: MemberView; text: string } | { message: string; text: string };

/** Built-in QR code reader: the staff member scans a member card inside the signed-in application. */
@Component({
  selector: 'app-scanner-page',
  imports: [MatButtonModule, LucideAngularModule, ScanVerdict],
  template: `
    <div class="card no-pad scanner">
      <div class="viewport" [hidden]="!!problem()">
        <video #video playsinline muted autoplay></video>
        <div class="aim" aria-hidden="true"></div>
        @if (checking()) {
          <p class="notice" role="status">Vérification du QR code…</p>
        } @else if (notice(); as message) {
          <p class="notice error" role="alert">{{ message }}</p>
        }
      </div>
      @if (verdict(); as v) {
        <app-scan-verdict [member]="memberOf(v)" [message]="messageOf(v)"
                          [duration]="verdictMs(v)" (dismissed)="next()" (openCard)="openCard($event)" />
      }
      @if (problem(); as message) {
        <div class="empty-state">
          <lucide-icon name="camera" [size]="40" />
          <h2>Scanner indisponible</h2>
          <p class="muted">{{ message }}</p>
          <button mat-flat-button type="button" (click)="retry()">Réessayer</button>
        </div>
      } @else {
        <div class="bar">
          <p class="muted">Visez le QR code de la carte de membre.</p>
          @if (cameras().length > 1) {
            <button mat-stroked-button type="button" class="switch" (click)="switchCamera()">
              <lucide-icon name="switch-camera" [size]="18" /> Changer de caméra
            </button>
          }
        </div>
      }
    </div>
  `,
  styleUrl: './scanner-page.scss',
})
export class ScannerPage {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly doc = inject(DOCUMENT);
  private readonly camera = inject(CAMERA);
  private readonly loadReader = inject(QR_READER);
  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');

  protected readonly problem = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected readonly checking = signal(false);
  protected readonly verdict = signal<Verdict | null>(null);
  protected readonly cameras = signal<MediaDeviceInfo[]>([]);
  /** Chosen camera; none means the back camera. */
  private deviceId: string | null = null;
  private stream: MediaStream | null = null;
  private reader: QrReader | null = null;
  /** Current capture; a stopped one drops the results still in flight. */
  private run = 0;
  private frame?: ReturnType<typeof setTimeout>;
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private last: { text: string; until: number } | null = null;

  constructor() {
    const visibility = () => (this.doc.visibilityState === 'hidden' ? this.stop() : void this.start());
    this.doc.addEventListener('visibilitychange', visibility);
    inject(DestroyRef).onDestroy(() => {
      this.doc.removeEventListener('visibilitychange', visibility);
      clearTimeout(this.noticeTimer);
      this.stop();
    });
    afterNextRender(() => void this.start());
  }

  protected async start(): Promise<void> {
    this.stop();
    const run = this.run;
    const { secure, media } = this.camera;
    if (!secure || !media?.getUserMedia) {
      this.problem.set(cameraProblem(null, secure));
      return;
    }
    const video: MediaTrackConstraints = this.deviceId ? { deviceId: { exact: this.deviceId } } : { facingMode: { ideal: 'environment' } };
    const [opened, loaded] = await Promise.allSettled([media.getUserMedia({ video, audio: false }), this.reader ?? this.loadReader()]);
    // a stream opened for nothing (reader failed, page left) must not keep the camera on
    if (opened.status === 'fulfilled' && (loaded.status === 'rejected' || run !== this.run)) {
      opened.value.getTracks().forEach((t) => t.stop());
    }
    if (run !== this.run) return;
    if (opened.status === 'rejected') {
      this.problem.set(cameraProblem(opened.reason, secure));
      return;
    }
    if (loaded.status === 'rejected') {
      this.problem.set(READER_FAILED);
      return;
    }
    const stream = opened.value;
    this.reader = loaded.value;
    this.stream = stream;
    this.problem.set(null);
    const el = this.video()!.nativeElement;
    el.srcObject = stream;
    el.play?.()?.catch(() => undefined);
    // device labels and ids are only listed once the permission is granted
    media.enumerateDevices?.().then(
      (all) => run === this.run && this.cameras.set(all.filter((d) => d.kind === 'videoinput')),
      () => undefined,
    );
    this.schedule(run);
  }

  /** Back to the default back camera: a chosen one may have disappeared. */
  protected retry(): void {
    this.deviceId = null;
    void this.start();
  }

  private stop(): void {
    this.run++;
    clearTimeout(this.frame);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    const el = this.video()?.nativeElement;
    if (el) el.srcObject = null;
  }

  protected switchCamera(): void {
    const list = this.cameras();
    if (list.length < 2) return;
    const current = this.stream?.getVideoTracks()[0]?.getSettings().deviceId ?? this.deviceId;
    const index = list.findIndex((d) => d.deviceId === current);
    this.deviceId = list[(index + 1) % list.length].deviceId;
    void this.start();
  }

  private schedule(run: number): void {
    this.frame = setTimeout(() => {
      if (run !== this.run) return;
      if (!this.checking() && !this.verdict()) {
        const el = this.video()?.nativeElement;
        const text = el && this.reader?.(el);
        if (text) void this.read(text, run);
      }
      this.schedule(run);
    }, FRAME_MS);
  }

  private async read(text: string, run: number): Promise<void> {
    if (this.last && this.last.text === text && Date.now() < this.last.until) return;
    const token = tokenFromQr(text, this.doc.location.origin);
    if (!token) {
      this.verdict.set({ message: NOT_A_CARD, text });
      return;
    }
    this.checking.set(true);
    try {
      const { member } = await this.api.scanMember(token);
      // a verified card is shown even if the page went to the background meanwhile
      this.verdict.set({ member, text });
    } catch (e) {
      if (run !== this.run) return;
      const error = apiError(e);
      // an expired or forged card is a refusal; a network failure is not the member's fault
      const gone = e instanceof HttpErrorResponse && (e.status === 410 || e.status === 404);
      if (error && gone) this.verdict.set({ message: error.message, text });
      else this.refuse(text, error?.message ?? 'Impossible de vérifier ce QR code : vérifiez votre connexion.');
    } finally {
      this.checking.set(false);
    }
  }

  protected memberOf(v: Verdict): MemberView | null {
    return 'member' in v ? v.member : null;
  }

  protected messageOf(v: Verdict): string {
    return 'message' in v ? v.message : '';
  }

  protected verdictMs(v: Verdict): number {
    return 'member' in v && scanVerdict(v.member).granted ? GRANTED_MS : REFUSED_MS;
  }

  /** Back to scanning; the same QR code shown a moment longer is not read again. */
  protected next(): void {
    const v = this.verdict();
    if (v) this.last = { text: v.text, until: Date.now() + NOTICE_MS };
    this.verdict.set(null);
  }

  protected openCard(code: string): void {
    this.verdict.set(null);
    this.router.navigate(['/fiche', code]).catch(() => undefined);
  }

  private refuse(text: string, message: string): void {
    this.last = { text, until: Date.now() + NOTICE_MS };
    this.notice.set(message);
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.notice.set(null), NOTICE_MS);
  }
}
