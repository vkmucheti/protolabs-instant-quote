import { Location, TitleCasePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { distinctUntilChanged, map, merge, startWith, Subject } from 'rxjs';

import { LeadTimeOptions } from '../lead-time-options/lead-time-options';
import { QuoteState, liveQuote, sameRequest } from '../live-quote';
import { PriceBreakNudge } from '../price-break-nudge/price-break-nudge';
import { PriceBreakdown } from '../price-breakdown/price-breakdown';
import { QuoteApiService } from '../quote-api.service';
import {
  DIMENSION_FIELDS,
  QuoteFormValue,
  clientErrorMessage,
  createQuoteForm,
  toQuoteRequest,
} from '../quote-form';
import { parseUrlState, toUrlQuery } from '../quote-url';
import { ApiError, Catalogue, QuoteRequest } from '../quote.models';

type CatalogueState =
  | { status: 'loading' }
  | { status: 'ready'; catalogue: Catalogue }
  | { status: 'error'; error: ApiError };

const DEFAULT_LEAD_TIME = 'standard';
const IDLE: QuoteState = { status: 'idle' };

/**
 * The order form and its live price. This is the only stateful component:
 * it owns the form, talks to the API and hands plain data to the
 * presentational children.
 */
@Component({
  selector: 'app-quote-page',
  imports: [ReactiveFormsModule, TitleCasePipe, LeadTimeOptions, PriceBreakdown, PriceBreakNudge],
  templateUrl: './quote-page.html',
  styleUrl: './quote-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QuotePage {
  private readonly api = inject(QuoteApiService);
  private readonly location = inject(Location);
  private readonly destroyRef = inject(DestroyRef);

  private readonly initialUrl = parseUrlState(this.location.path().split('?')[1] ?? '');
  protected readonly dimensionFields = DIMENSION_FIELDS;

  // ------------------------------------------------------------ catalogue
  protected readonly catalogue = signal<CatalogueState>({ status: 'loading' });

  // ------------------------------------------------------------ form
  protected readonly form = createQuoteForm(this.initialUrl.form);

  /** The form's raw value as a signal, so computed state can depend on it. */
  private readonly formValue = toSignal(
    this.form.valueChanges.pipe(
      map(() => this.form.getRawValue()),
      startWith(this.form.getRawValue()),
    ),
    { requireSync: true },
  );

  // ------------------------------------------------------------ live quote
  private readonly retry$ = new Subject<void>();

  private readonly requests$ = merge(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => toQuoteRequest(this.form)),
      distinctUntilChanged(sameRequest),
    ),
    this.retry$.pipe(map(() => toQuoteRequest(this.form))),
  );

  protected readonly state = toSignal(
    liveQuote(this.requests$, (request) => this.api.getQuote(request)),
    { initialValue: IDLE },
  );

  /** The last finished result (success, error or idle), kept while a new request is loading. */
  private readonly settled = linkedSignal<QuoteState, QuoteState>({
    source: this.state,
    computation: (state, previous) =>
      state.status === 'loading' ? (previous?.value ?? IDLE) : state,
  });

  /** The quote to display: the current one, or the previous one (dimmed) while repricing. */
  protected readonly quote = computed(() => {
    const state = this.state();
    if (state.status === 'success') return state.quote;
    if (state.status === 'loading') return state.previous;
    return null;
  });

  protected readonly repricing = computed(() => this.state().status === 'loading');

  protected readonly selectedLeadTime = signal<string | null>(
    this.initialUrl.leadTime ?? DEFAULT_LEAD_TIME,
  );

  protected readonly selectedOption = computed(() => {
    const options = this.quote()?.options ?? [];
    const code = this.selectedLeadTime();
    return (
      options.find((o) => o.leadTime.code === code) ??
      options.find((o) => o.leadTime.code === DEFAULT_LEAD_TIME) ??
      options[0] ??
      null
    );
  });

  /**
   * API field errors, keyed by dotted path. An error only shows while the
   * field still holds the value the API rejected; editing the field hides it.
   */
  private readonly serverErrors = computed(() => {
    const settled = this.settled();
    const errors = new Map<string, string>();
    if (settled.status !== 'error') return errors;
    const current = this.formValue();
    for (const { field, message } of settled.error.fields) {
      if (this.form.get(field) && valueAt(current, field) === valueAt(settled.request, field)) {
        errors.set(field, message);
      }
    }
    return errors;
  });

  /** Errors that can't be shown against a field (server down, unexpected response…). */
  protected readonly generalError = computed(() => {
    const state = this.state();
    if (state.status !== 'error') return null;
    const hasFieldError = state.error.fields.some((f) => this.form.get(f.field));
    return hasFieldError ? null : state.error;
  });

  constructor() {
    this.loadCatalogue();

    // Keep the URL in step with the form, so refresh and shared links restore it.
    effect(() => {
      const query = toUrlQuery(this.formValue(), this.selectedLeadTime());
      this.location.replaceState(this.location.path().split('?')[0] || '/', query);
    });
  }

  protected loadCatalogue(): void {
    this.catalogue.set({ status: 'loading' });
    this.api
      .getCatalogue()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (catalogue) => {
          this.catalogue.set({ status: 'ready', catalogue });
          const material = this.form.controls.material;
          if (!material.value && catalogue.materials.length > 0) {
            material.setValue(catalogue.materials[0].code);
          }
        },
        error: (error: ApiError) => this.catalogue.set({ status: 'error', error }),
      });
  }

  protected retryQuote(): void {
    this.retry$.next();
  }

  protected applyPriceBreak(quantity: number): void {
    const control = this.form.controls.quantity;
    control.setValue(quantity);
    control.markAsDirty();
  }

  /** The message to show under a field: client-side first, then the API's. */
  protected errorFor(path: string): string | null {
    const control = this.form.get(path);
    if (!control) return null;
    if (control.invalid && (control.touched || control.dirty)) {
      return clientErrorMessage(path.split('.').pop()!, control.errors);
    }
    return this.serverErrors().get(path) ?? null;
  }
}

function valueAt(source: QuoteFormValue | QuoteRequest, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((value, key) => (value as Record<string, unknown> | null)?.[key], source);
}
