import { Observable, catchError, concat, map, of, scan, switchMap, timer } from 'rxjs';

import { ApiError, QuoteRequest, QuoteResponse } from './quote.models';

export const QUOTE_DEBOUNCE_MS = 300;

export type QuoteState =
  /** The form is incomplete or has client-side errors: nothing to price. */
  | { status: 'idle' }
  /** A request is waiting out the debounce or in flight. `previous` is the last price, now stale. */
  | { status: 'loading'; request: QuoteRequest; previous: QuoteResponse | null }
  | { status: 'success'; request: QuoteRequest; quote: QuoteResponse }
  | { status: 'error'; request: QuoteRequest; error: ApiError };

type Fetch = (request: QuoteRequest) => Observable<QuoteResponse>;

/**
 * Turns a stream of form configurations into a stream of quote states.
 *
 * - Debounce: each new request waits `debounceMs` before it is sent, so typing
 *   "125" sends one request, not three.
 * - Out-of-order safety: `switchMap` unsubscribes from the previous timer *and*
 *   its in-flight HTTP call whenever a newer request arrives. A slow response
 *   for an old configuration can therefore never overwrite a newer one.
 * - The state flips to `loading` straight away, so the screen never presents
 *   a price for values the customer has already changed.
 */
export function liveQuote(
  requests$: Observable<QuoteRequest | null>,
  fetch: Fetch,
  debounceMs = QUOTE_DEBOUNCE_MS,
): Observable<QuoteState> {
  return requests$.pipe(
    switchMap((request): Observable<QuoteState> => {
      if (request === null) {
        return of({ status: 'idle' });
      }
      return concat(
        of<QuoteState>({ status: 'loading', request, previous: null }),
        timer(debounceMs).pipe(
          switchMap(() => fetch(request)),
          map((quote): QuoteState => ({ status: 'success', request, quote })),
          catchError((error: ApiError) => of<QuoteState>({ status: 'error', request, error })),
        ),
      );
    }),
    // Carry the last good quote into `loading` so the UI can show it, dimmed.
    scan<QuoteState, QuoteState>(
      (last, next) => {
        if (next.status !== 'loading') return next;
        const previous =
          last.status === 'success' ? last.quote : last.status === 'loading' ? last.previous : null;
        return { ...next, previous };
      },
      { status: 'idle' },
    ),
  );
}

export function sameRequest(a: QuoteRequest | null, b: QuoteRequest | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
