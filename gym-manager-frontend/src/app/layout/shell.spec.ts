import { importProvidersFrom, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../core/auth.service';
import { ConfigService } from '../core/config.service';
import { APP_ICONS } from '../core/icons';
import { Permission } from '../core/models';
import { Shell } from './shell';

describe('barre du haut', () => {
  afterEach(() => vi.restoreAllMocks());

  function render(granted: Permission[]) {
    TestBed.configureTestingModule({
      imports: [Shell],
      providers: [
        provideRouter([]),
        importProvidersFrom(LucideAngularModule.pick(APP_ICONS)),
        {
          provide: AuthService,
          useValue: { can: (p: Permission) => granted.includes(p), photoUrl: signal(null), user: signal({ username: 'resp', roleName: 'Accueil' }), logout: vi.fn() },
        },
        { provide: ConfigService, useValue: { markUrl: signal(''), clubName: signal('Club'), config: signal(null) } },
      ],
    });
    const fixture = TestBed.createComponent(Shell);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('montre le bouton Scanner avec le droit Fiche adhérent', () => {
    const button = render(['MEMBER_CARD']).querySelector('.topbar a[aria-label="Scanner"]');
    expect(button).not.toBeNull();
    expect(button!.getAttribute('href')).toBe('/scanner');
  });

  it('sans le droit Fiche adhérent, pas de bouton Scanner', () => {
    expect(render(['MEMBERS']).querySelector('.topbar a[aria-label="Scanner"]')).toBeNull();
  });
});
