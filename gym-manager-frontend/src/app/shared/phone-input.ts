import { Component, DestroyRef, ElementRef, booleanAttribute, computed, forwardRef, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl, ControlValueAccessor, FormControl, NG_VALIDATORS, NG_VALUE_ACCESSOR, ReactiveFormsModule, ValidationErrors, Validator,
} from '@angular/forms';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatFormFieldModule, SubscriptSizing } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { LucideAngularModule } from 'lucide-angular';
import { CountryCode, getCountryCallingCode, parsePhoneNumberFromString } from 'libphonenumber-js/min';
import { ConfigService } from '../core/config.service';
import { PhoneCountry } from '../core/models';

/**
 * Value of a phone field. `country` null: not chosen yet, the field opens on the country of a stored "+…" number,
 * otherwise on the club's country (the server reads a null country the same way).
 */
export interface PhoneValue { country: string | null; number: string; }

/** Country a stored number opens on: its dial code for "+…" (longest match, club's country then main country first), else the club's. */
export function phoneCountryOf(number: string, clubCountry: string, countries: PhoneCountry[]): string {
  if (!number.trim().startsWith('+')) return clubCountry;
  const digits = number.replace(/\D/g, '');
  const matching = countries.filter((c) => digits.startsWith(c.dialCode));
  const longest = Math.max(0, ...matching.map((c) => c.dialCode.length));
  const best = matching.filter((c) => c.dialCode.length === longest);
  return (best.find((c) => c.code === clubCountry) ?? best.find((c) => c.primary) ?? best[0])?.code ?? clubCountry;
}

/** Name or dial code: "maroc", "+212" and "212" all find Morocco. */
export function filterCountries(countries: PhoneCountry[], query: string): PhoneCountry[] {
  const q = normalize(query);
  if (!q) return countries;
  const digits = /^\+?\d+$/.test(q) ? q.replace('+', '') : '';
  return countries.filter((c) => (digits ? c.dialCode.startsWith(digits) : normalize(c.label).includes(q)));
}

/** Characters a phone number may be typed with; the server strips the separators. */
const PHONE_CHARS = /[^\d\s+().\-/]/g;

/** Drops what cannot belong to a phone number (letters, symbols), as it is typed or pasted. */
export function phoneChars(value: string): string {
  return value.replace(PHONE_CHARS, '');
}

/** Blocks a typed character that cannot belong to a phone number; a paste is cleaned by {@link phoneChars}. */
export function blockNonPhoneChars(ev: InputEvent): void {
  if (ev.data && ev.inputType.startsWith('insert') && ev.inputType !== 'insertFromPaste' && phoneChars(ev.data) !== ev.data) {
    ev.preventDefault();
  }
}

/**
 * Same rules as the server (RegionalCatalog.parsePhone): the number must be valid for the chosen country's dial code;
 * Morocco accepts any 10-digit 05/06/07 number, since libphonenumber misses allocated ranges (074, 079…).
 */
export function isValidPhone(raw: string, country: string): boolean {
  const v = raw.replace(/[\s.\-()/]/g, '');
  if (!/^\+?\d{1,20}$/.test(v)) return false;
  try {
    const n = parsePhoneNumberFromString(v, country as CountryCode);
    if (!n || n.countryCallingCode !== getCountryCallingCode(country as CountryCode)) return false;
    if (n.countryCallingCode === '212' && /^0[5-7]\d{8}$/.test('0' + n.nationalNumber)) return true;
    return n.isValid();
  } catch {
    return false;
  }
}

function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** Phone number with its country: flag and "+dial code" button on the left opening a filterable list, number on the right. */
@Component({
  selector: 'app-phone-input',
  imports: [ReactiveFormsModule, MatFormFieldModule, MatInputModule, MatMenuModule, LucideAngularModule],
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => PhoneInput), multi: true },
    { provide: NG_VALIDATORS, useExisting: forwardRef(() => PhoneInput), multi: true },
  ],
  host: { class: 'phone-input' },
  template: `
    <mat-form-field class="w-full" [subscriptSizing]="subscriptSizing()">
      @if (label()) {<mat-label>{{ label() }}</mat-label>}
      <button matPrefix type="button" class="phone-country" [matMenuTriggerFor]="menu" (menuOpened)="opened()" [disabled]="disabled()"
              [attr.aria-label]="'Pays du numéro : ' + (current()?.label ?? country())">
        <span [class]="'fi fi-' + country().toLowerCase()" aria-hidden="true"></span>
        <span class="phone-dial">+{{ current()?.dialCode ?? '' }}</span>
        <lucide-icon name="chevron-down" [size]="14" />
      </button>
      <input #number matInput type="tel" inputmode="tel" autocomplete="tel" [id]="inputId()" [formControl]="ctrl" [required]="required()"
             [placeholder]="current()?.example ?? ''" [errorStateMatcher]="matcher" [attr.aria-label]="label() ? null : 'Téléphone'"
             (beforeinput)="blockNonPhoneChars($event)" (blur)="onTouched(); blurred.emit()" />
      @if (warning()) {<mat-hint class="field-warning">{{ warning() }}</mat-hint>}
      @else if (hint()) {<mat-hint>{{ hint() }}</mat-hint>}
      @if (requiredError()) {<mat-error>Téléphone requis</mat-error>}
      @else if (formatError()) {<mat-error>Numéro invalide pour {{ current()?.label ?? 'ce pays' }}</mat-error>}
      @else if (serverError()) {<mat-error>{{ serverError() }}</mat-error>}
    </mat-form-field>
    <mat-menu #menu="matMenu" class="phone-country-menu" (closed)="query.set('')">
      <div class="phone-country-search" (click)="$event.stopPropagation()" (keydown)="searchKey($event)">
        <input #search type="search" placeholder="Pays ou indicatif" aria-label="Rechercher un pays ou un indicatif" autocomplete="off"
               [value]="query()" (input)="query.set(search.value)" />
      </div>
      @for (c of filtered(); track c.code) {
        <button mat-menu-item type="button" (click)="pick(c)">
          <span [class]="'fi fi-' + c.code.toLowerCase()" aria-hidden="true"></span>
          <span class="phone-country-name">{{ c.label }}</span><span class="muted">+{{ c.dialCode }}</span>
        </button>
      } @empty {
        <p class="muted small phone-country-empty">Aucun pays</p>
      }
    </mat-menu>
  `,
})
export class PhoneInput implements ControlValueAccessor, Validator {
  label = input('');
  hint = input('');
  /** Shown in place of the hint, e.g. a number shared with a sibling. */
  warning = input('');
  /** The number field was left (after the touched state is updated). */
  blurred = output<void>();
  inputId = input('');
  required = input(false, { transform: booleanAttribute });
  subscriptSizing = input<SubscriptSizing>('fixed');

  protected readonly blockNonPhoneChars = blockNonPhoneChars;
  private config = inject(ConfigService);
  readonly ctrl = new FormControl('', { nonNullable: true });
  readonly query = signal('');
  readonly disabled = signal(false);
  /** Country picked in the list or written with the value; null: derived from the written number. */
  private chosen = signal<string | null>(null);
  private written = signal('');
  readonly country = computed(() => this.chosen() ?? phoneCountryOf(this.written(), this.config.country(), this.config.phoneCountries()));
  readonly current = computed(() => this.config.phoneCountries().find((c) => c.code === this.country()));
  readonly filtered = computed(() => filterCountries(this.config.phoneCountries(), this.query()));
  private numberInput = viewChild.required<ElementRef<HTMLInputElement>>('number');
  private searchInput = viewChild<ElementRef<HTMLInputElement>>('search');
  private outer: AbstractControl | null = null;

  matcher: ErrorStateMatcher = {
    isErrorState: (c, form) => !!(this.outer?.invalid && (c?.touched || this.outer?.touched || form?.submitted)),
  };

  private onChange: (v: PhoneValue) => void = () => {};
  onTouched: () => void = () => {};

  constructor() {
    this.config.loadPhoneCountries();
    this.ctrl.valueChanges.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe((v) => {
      const clean = phoneChars(v);
      if (clean !== v) this.ctrl.setValue(clean);
      else this.emit();
    });
  }

  requiredError(): boolean {
    return !!this.outer?.hasError('required');
  }

  formatError(): boolean {
    return !!this.outer?.hasError('phone');
  }

  /** Error set from outside on the form control (duplicate number found by the server). */
  serverError(): string {
    return this.outer?.errors?.['server'] ?? '';
  }

  opened(): void {
    setTimeout(() => this.searchInput()?.nativeElement.focus());
  }

  /** Typing stays in the search box (the menu would use letters to jump between items); arrows, Tab and Escape reach the menu. */
  searchKey(ev: KeyboardEvent): void {
    if (!['ArrowDown', 'ArrowUp', 'Tab', 'Escape'].includes(ev.key)) ev.stopPropagation();
  }

  pick(c: PhoneCountry): void {
    this.chosen.set(c.code);
    this.emit();
    this.numberInput().nativeElement.focus();
  }

  private emit(): void {
    this.onChange({ country: this.country(), number: this.ctrl.value });
  }

  writeValue(v: PhoneValue | string | null | undefined): void {
    const value = typeof v === 'string' ? { country: null, number: v } : v;
    this.chosen.set(value?.country ?? null);
    this.written.set(value?.number ?? '');
    this.ctrl.setValue(value?.number ?? '', { emitEvent: false });
  }

  registerOnChange(fn: (v: PhoneValue) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
    if (disabled) this.ctrl.disable({ emitEvent: false });
    else this.ctrl.enable({ emitEvent: false });
  }

  validate(control: AbstractControl): ValidationErrors | null {
    this.outer = control;
    const value = this.ctrl.value.trim();
    if (!value) return this.required() ? { required: true } : null;
    return isValidPhone(value, this.country()) ? null : { phone: true };
  }
}
