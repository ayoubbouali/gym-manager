import { importProvidersFrom, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ICONS } from '../../core/icons';
import { PortalAuthService } from '../portal-auth.service';
import { portalMe } from '../portal.testing';
import { PLANNING_VIEW_KEY, PortalPlanningPage } from './planning';

const SPORTS = [
  { id: 2, name: 'Aérobic', color: '#e87ba4', coaches: ['Nadia K.'], schedules: [{ day: 1, start: '18:00', end: '19:00' }, { day: 4, start: '09:00', end: '10:30' }] },
  { id: 9, name: 'Boxe', color: '#2a78d6', coaches: [], schedules: [{ day: 2, start: '20:00', end: '21:00' }] },
];

describe('planning de l’adhérent', () => {
  let changes: ReturnType<typeof signal<number>>;
  let site: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.removeItem(PLANNING_VIEW_KEY);
    changes = signal(0);
    site = vi.fn().mockResolvedValue({ sports: SPORTS, events: [] });
    TestBed.configureTestingModule({
      imports: [PortalPlanningPage],
      providers: [
        provideRouter([]),
        importProvidersFrom(LucideAngularModule.pick(APP_ICONS)),
        { provide: PortalAuthService, useValue: { me: signal(portalMe()), changes, site } },
      ],
    });
  });

  afterEach(() => localStorage.removeItem(PLANNING_VIEW_KEY));

  async function render() {
    const f = TestBed.createComponent(PortalPlanningPage);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return { f, el: f.nativeElement as HTMLElement };
  }

  it('en liste par défaut, seulement les sports de l’adhérent', async () => {
    const { el } = await render();
    expect(el.querySelector('.wk')).toBeNull();
    expect(el.querySelectorAll('.day').length).toBe(2);
    expect(el.textContent).not.toContain('Boxe');
  });

  it('« Semaine » affiche la grille, place les séances et retient le choix', async () => {
    const { f, el } = await render();
    (el.querySelectorAll('.seg button')[1] as HTMLButtonElement).click();
    f.detectChanges();
    expect(el.querySelectorAll('.wk-head').length).toBe(7);
    const blocks = el.querySelectorAll<HTMLElement>('.wk-ev');
    expect(blocks.length).toBe(2);
    // 09:00 is the first hour of the grid, 18:00 nine hours below
    expect(blocks[0].style.top).toBe(`${9 * 56}px`);
    expect(blocks[1].style.top).toBe('0px');
    expect(localStorage.getItem(PLANNING_VIEW_KEY)).toBe('week');

    blocks[0].click();
    f.detectChanges();
    expect(el.querySelector('.wk-detail')!.textContent).toContain('Nadia K.');
  });

  it('un changement du club recharge le planning', async () => {
    const { f } = await render();
    expect(site).toHaveBeenCalledTimes(1);
    changes.set(1);
    f.detectChanges();
    expect(site).toHaveBeenCalledTimes(2);
  });
});
