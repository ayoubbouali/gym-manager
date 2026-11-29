import { Component, ElementRef, ViewEncapsulation, computed, inject, input, model, signal, viewChild } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { PhoneCountry } from '../core/models';
import { blockNonPhoneChars, filterCountries, phoneChars } from '../shared/phone-input';
import { PortalAuthService } from './portal-auth.service';

/** Shown when the list cannot be loaded: Morocco is the default country of the sign-in. */
const MOROCCO: PhoneCountry = { code: 'MA', label: 'Maroc', dialCode: '212', example: '06 12 34 56 78', primary: true };

/** Morocco first, then the other countries in the server's order. */
export function moroccoFirst(countries: PhoneCountry[]): PhoneCountry[] {
  const ma = countries.find((c) => c.code === MOROCCO.code) ?? MOROCCO;
  return [ma, ...countries.filter((c) => c.code !== MOROCCO.code)];
}

/** Member area phone field: flag and dial code opening a searchable country list, then the number. */
@Component({
  selector: 'gm-portal-phone',
  imports: [LucideAngularModule],
  template: `
    <div class="p-phone" [class.open]="open()" (keydown.escape)="close(true)" (focusout)="focusOut($event)">
      <div class="p-phone-row">
        <button #trigger type="button" class="p-phone-country" (click)="toggle()" aria-haspopup="listbox"
                [attr.aria-expanded]="open()" [attr.aria-label]="'Pays : ' + current().label + ', indicatif +' + current().dialCode">
          <span [class]="'fi fi-' + current().code.toLowerCase()" aria-hidden="true"></span>
          <span class="p-phone-dial">+{{ current().dialCode }}</span>
          <lucide-icon name="chevron-down" [size]="15" class="p-phone-chevron" />
        </button>
        <input [id]="inputId()" name="phone" type="tel" inputmode="tel" autocomplete="tel-national" required
               [value]="number()" (beforeinput)="blockNonPhoneChars($event)" (input)="typed(field)" [placeholder]="current().example || ''" #field />
      </div>
      @if (open()) {
        <div class="p-phone-panel" (keydown)="arrows($event)">
          <div class="p-phone-search">
            <lucide-icon name="search" [size]="16" />
            <input #search type="search" placeholder="Pays ou indicatif" aria-label="Rechercher un pays ou un indicatif"
                   autocomplete="off" [value]="query()" (input)="query.set(search.value)" />
          </div>
          <ul class="p-phone-list" role="listbox" aria-label="Pays">
            @for (c of filtered(); track c.code) {
              <li role="option" [attr.aria-selected]="c.code === country()">
                <button type="button" class="p-phone-opt" [class.on]="c.code === country()" (click)="pick(c)">
                  <span [class]="'fi fi-' + c.code.toLowerCase()" aria-hidden="true"></span>
                  <span class="p-phone-name">{{ c.label }}</span>
                  <span class="p-phone-code">+{{ c.dialCode }}</span>
                </button>
              </li>
            } @empty {
              <li class="p-phone-empty">Aucun pays</li>
            }
          </ul>
        </div>
      }
    </div>
  `,
  styleUrls: ['./portal-phone-field.scss'],
  encapsulation: ViewEncapsulation.None,
})
export class PortalPhoneField {
  readonly number = model('');
  /** ISO code of the country the number is read in. */
  readonly country = model(MOROCCO.code);
  readonly inputId = input('');

  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  private readonly search = viewChild<ElementRef<HTMLInputElement>>('search');

  private readonly countries = signal<PhoneCountry[]>([MOROCCO]);
  protected readonly open = signal(false);
  protected readonly query = signal('');
  protected readonly current = computed(() => this.countries().find((c) => c.code === this.country()) ?? MOROCCO);
  protected readonly filtered = computed(() => filterCountries(this.countries(), this.query()));

  constructor() {
    inject(PortalAuthService).phoneCountries().then(
      (list) => this.countries.set(moroccoFirst(list)),
      () => undefined,
    );
  }

  protected readonly blockNonPhoneChars = blockNonPhoneChars;

  /** Pasted or autofilled letters are dropped too. */
  protected typed(field: HTMLInputElement): void {
    const clean = phoneChars(field.value);
    if (clean !== field.value) field.value = clean;
    this.number.set(clean);
  }

  protected toggle(): void {
    if (this.open()) {
      this.close(false);
      return;
    }
    this.query.set('');
    this.open.set(true);
    setTimeout(() => this.search()?.nativeElement.focus());
  }

  protected pick(c: PhoneCountry): void {
    this.country.set(c.code);
    this.open.set(false);
    this.field().nativeElement.focus();
  }

  protected close(refocus: boolean): void {
    if (!this.open()) return;
    this.open.set(false);
    if (refocus) this.trigger().nativeElement.focus();
  }

  /** Closes the list when the focus leaves the field (Tab, click elsewhere). */
  protected focusOut(ev: FocusEvent): void {
    const next = ev.relatedTarget as Node | null;
    if (next && this.host.nativeElement.contains(next)) return;
    this.open.set(false);
  }

  /** Up and down move between the search box and the countries. */
  protected arrows(ev: KeyboardEvent): void {
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
    const root = this.host.nativeElement as HTMLElement;
    const items = [root.querySelector<HTMLElement>('.p-phone-search input'), ...root.querySelectorAll<HTMLElement>('.p-phone-opt')]
      .filter((e): e is HTMLElement => !!e);
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = items[Math.min(items.length - 1, Math.max(0, at + (ev.key === 'ArrowDown' ? 1 : -1)))];
    ev.preventDefault();
    next?.focus();
  }
}
