import { DOCUMENT, Injectable, inject, signal } from '@angular/core';

const KEY = 'gm-theme';

function stored(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Light / dark theme of the member area, saved under the same key as the staff application's. */
@Injectable({ providedIn: 'root' })
export class PortalTheme {
  private doc = inject(DOCUMENT);
  readonly dark = signal(this.initial());

  private initial(): boolean {
    const s = stored();
    if (s) return s === 'dark';
    return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
  }

  apply(): void {
    this.doc.documentElement.classList.toggle('dark', this.dark());
  }

  toggle(): void {
    this.dark.set(!this.dark());
    try {
      localStorage.setItem(KEY, this.dark() ? 'dark' : 'light');
    } catch {
      /* private mode */
    }
    this.apply();
  }
}
