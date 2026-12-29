import { Observable } from 'rxjs';
import { TestScheduler } from 'rxjs/testing';

import { QuoteState, liveQuote } from './live-quote';
import { ApiError, QuoteRequest, QuoteResponse } from './quote.models';
import { WORKED_EXAMPLE, quoteFor } from './testing';

const DEBOUNCE = 3; // virtual milliseconds

const a: QuoteRequest = WORKED_EXAMPLE;
const b: QuoteRequest = { ...WORKED_EXAMPLE, quantity: 50 };
const quoteA = quoteFor(a);
const quoteB = quoteFor(b);

describe('liveQuote', () => {
  let scheduler: TestScheduler;

  beforeEach(() => {
    scheduler = new TestScheduler((actual, expected) => expect(actual).toEqual(expected));
  });

  it('is idle while there is nothing to price', () => {
    scheduler.run(({ cold, expectObservable }) => {
      const requests$ = cold<QuoteRequest | null>('n', { n: null });
      const fetch = () => cold<QuoteResponse>('');
      expectObservable(liveQuote(requests$, fetch, DEBOUNCE)).toBe('i', {
        i: { status: 'idle' },
      });
    });
  });

  it('shows loading at once, then the price after the debounce and the response', () => {
    scheduler.run(({ cold, expectObservable }) => {
      const requests$ = cold('a', { a });
      const fetch = () => cold('-r|', { r: quoteA });

      // t0: loading; t3: debounce ends, request sent; t4: response arrives.
      expectObservable(liveQuote(requests$, fetch, DEBOUNCE)).toBe('l---s', {
        l: { status: 'loading', request: a, previous: null },
        s: { status: 'success', request: a, quote: quoteA },
      } satisfies Record<string, QuoteState>);
    });
  });

  it('sends one request for a burst of edits (debounce)', () => {
    scheduler.run(({ cold, expectObservable }) => {
      const requests$ = cold('ab', { a, b });
      const fetched: QuoteRequest[] = [];
      const fetch = (request: QuoteRequest) => {
        fetched.push(request);
        return cold('r|', { r: quoteFor(request) });
      };

      expectObservable(liveQuote(requests$, fetch, DEBOUNCE)).toBe('lm--s', {
        l: { status: 'loading', request: a, previous: null },
        m: { status: 'loading', request: b, previous: null },
        s: { status: 'success', request: b, quote: quoteB },
      });
      scheduler.flush();
      expect(fetched).toEqual([b]);
    });
  });

  it('drops a slow response for an older configuration (out of order)', () => {
    scheduler.run(({ cold, hot, expectObservable, expectSubscriptions }) => {
      // `a` is sent at t3 and would answer at t13; `b` arrives at t5 and answers at t9.
      const requests$ = hot('a----b', { a, b });
      const slowA = cold<QuoteResponse>('----------r|', { r: quoteA });
      const fastB = cold<QuoteResponse>('-r|', { r: quoteB });
      const fetch = (request: QuoteRequest): Observable<QuoteResponse> =>
        request === a ? slowA : fastB;

      expectObservable(liveQuote(requests$, fetch, DEBOUNCE)).toBe('l----m---s', {
        l: { status: 'loading', request: a, previous: null },
        m: { status: 'loading', request: b, previous: null },
        s: { status: 'success', request: b, quote: quoteB },
      });
      // The request for `a` was cancelled as soon as `b` arrived.
      expectSubscriptions(slowA.subscriptions).toBe('---^-!');
    });
  });

  it('keeps the last price as `previous` while repricing', () => {
    scheduler.run(({ cold, hot, expectObservable }) => {
      const requests$ = hot('a-----b', { a, b });
      const fetch = (request: QuoteRequest) => cold('r|', { r: quoteFor(request) });

      expectObservable(liveQuote(requests$, fetch, DEBOUNCE)).toBe('l--s--m--t', {
        l: { status: 'loading', request: a, previous: null },
        s: { status: 'success', request: a, quote: quoteA },
        m: { status: 'loading', request: b, previous: quoteA },
        t: { status: 'success', request: b, quote: quoteB },
      });
    });
  });

  it('reports API errors for the request that caused them and keeps listening', () => {
    const error: ApiError = { status: 422, code: 'validation_error', message: 'x', fields: [] };
    scheduler.run(({ cold, hot, expectObservable }) => {
      const requests$ = hot('a-----b', { a, b });
      const fetch = (request: QuoteRequest) =>
        request === a ? cold<QuoteResponse>('#', undefined, error) : cold('r|', { r: quoteB });

      expectObservable(liveQuote(requests$, fetch, DEBOUNCE)).toBe('l--e--m--s', {
        l: { status: 'loading', request: a, previous: null },
        e: { status: 'error', request: a, error },
        m: { status: 'loading', request: b, previous: null },
        s: { status: 'success', request: b, quote: quoteB },
      });
    });
  });
});
