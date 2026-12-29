import { Location } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { SpyLocation, provideLocationMocks } from '@angular/common/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { QUOTE_DEBOUNCE_MS } from '../live-quote';
import { QuoteResponse } from '../quote.models';
import { CATALOGUE, WORKED_EXAMPLE, quoteFor } from '../testing';
import { QuotePage } from './quote-page';

describe('QuotePage', () => {
  let fixture: ComponentFixture<QuotePage>;
  let http: HttpTestingController;
  let location: SpyLocation;

  function configure(initialPath = '/'): void {
    TestBed.configureTestingModule({
      imports: [QuotePage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideLocationMocks()],
    });
    http = TestBed.inject(HttpTestingController);
    location = TestBed.inject(Location) as SpyLocation;
    location.setInitialPath(initialPath);
    fixture = TestBed.createComponent(QuotePage);
    render();
  }

  function setup(initialPath = '/'): void {
    configure(initialPath);
    http.expectOne('/api/catalogue').flush(CATALOGUE);
    render();
  }

  // ------------------------------------------------------------ helpers

  const root = () => fixture.nativeElement as HTMLElement;
  const query = <T extends Element = HTMLElement>(selector: string) =>
    root().querySelector<T>(selector);
  const queryAll = (selector: string) => Array.from(root().querySelectorAll<HTMLElement>(selector));
  const text = (selector: string) =>
    query(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;

  function render(): void {
    TestBed.tick();
    fixture.detectChanges();
  }

  function type(id: string, value: string | number): void {
    const input = query<HTMLInputElement>(`#${id}`)!;
    input.value = String(value);
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    render();
  }

  function enterPart(request = WORKED_EXAMPLE): void {
    type('length', request.dimensionsMm.length);
    type('width', request.dimensionsMm.width);
    type('height', request.dimensionsMm.height);
    type('quantity', request.quantity);
  }

  /** Let the debounce run out and return the quote request that was sent. */
  function debounce(): TestRequest {
    vi.advanceTimersByTime(QUOTE_DEBOUNCE_MS);
    render();
    return http.expectOne('/api/quotes');
  }

  function respond(request: TestRequest, body: QuoteResponse = quoteFor()): void {
    request.flush(body);
    render();
  }

  function click(selector: string): void {
    query<HTMLElement>(selector)!.click();
    render();
  }

  const optionTotals = () =>
    queryAll('[data-testid="option-total"]').map((e) => e.textContent?.trim());
  const breakdownTotal = () => text('[data-testid="breakdown-total"]');

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  // ------------------------------------------------------------ tests

  it('picks the first material and asks for the size before pricing', () => {
    setup();

    expect(query<HTMLSelectElement>('#material')!.value).toBe('aluminium-6061');
    expect(text('[data-testid="empty-state"]')).toContain('Enter your part');
    vi.advanceTimersByTime(QUOTE_DEBOUNCE_MS * 2);
    http.expectNone('/api/quotes');
  });

  it('prices the part once the customer stops typing, not on every keystroke', () => {
    setup();
    type('length', 5);
    type('length', 50); // still inside the debounce window
    enterPart();

    const request = debounce();
    expect(request.request.body).toEqual(WORKED_EXAMPLE);
    respond(request);

    expect(optionTotals()).toEqual(['$304.20', '$338.00', '$507.00']);
    expect(breakdownTotal()).toBe('$338.00'); // Standard is selected by default
    expect(text('app-lead-time-options')).toContain('$13.52 per part');
    expect(text('app-lead-time-options')).toContain('Arrives Mon 11 Jan');
  });

  it('shows the breakdown of the lead time the customer selects', () => {
    setup();
    enterPart();
    respond(debounce());

    click('input[name="leadTime"][value="expedited"]');

    expect(breakdownTotal()).toBe('$507.00');
    expect(text('[data-line="lead_time"]')).toContain('$169.00');
  });

  it('marks the old price as out of date as soon as the form changes', () => {
    setup();
    enterPart();
    respond(debounce());

    type('quantity', 30);

    expect(query('.quote')!.classList).toContain('stale');
    expect(text('.status')).toBe('Updating price…');
    respond(debounce(), { ...quoteFor(), quantity: 30 });
    expect(query('.quote')!.classList).not.toContain('stale');
  });

  it('ignores a response for values the customer has already changed', () => {
    setup();
    enterPart();
    const first = debounce();

    type('quantity', 40); // the first request is still in flight
    expect(first.cancelled).toBe(true);

    const second = debounce();
    expect(second.request.body.quantity).toBe(40);
    const newer = quoteFor();
    newer.options[1] = { ...newer.options[1], total: '999.00' };
    respond(second, newer);

    expect(breakdownTotal()).toBe('$999.00');
  });

  it('shows an API error against the field it belongs to', () => {
    setup();
    enterPart({ ...WORKED_EXAMPLE, dimensionsMm: { length: 50, width: 40, height: 151 } });

    debounce().flush(
      {
        error: {
          code: 'validation_error',
          message: 'The request has 1 problem.',
          fields: [{ field: 'dimensionsMm.height', message: 'Height can be at most 150 mm.' }],
        },
      },
      { status: 422, statusText: 'Unprocessable Entity' },
    );
    render();

    expect(text('#height-error')).toBe('Height can be at most 150 mm.');
    expect(query('#height')!.getAttribute('aria-invalid')).toBe('true');
    expect(query('[role="alert"]')).toBeNull();

    type('height', 100); // fixing the field hides its error straight away
    expect(query('#height-error')).toBeNull();
    respond(debounce());
  });

  it('shows client-side problems without calling the API', () => {
    setup();
    enterPart();
    type('width', -1);

    expect(text('#width-error')).toBe('Must be greater than 0 mm.');
    vi.advanceTimersByTime(QUOTE_DEBOUNCE_MS * 2);
    http.expectNone('/api/quotes');
  });

  it('shows a general error with a way to try again', () => {
    setup();
    enterPart();
    debounce().flush('boom', { status: 500, statusText: 'Server Error' });
    render();

    expect(text('[role="alert"]')).toContain('Something went wrong');
    click('[role="alert"] button');

    respond(debounce());
    expect(query('[role="alert"]')).toBeNull();
    expect(breakdownTotal()).toBe('$338.00');
  });

  it('offers the next price break and applies it in one click', () => {
    setup();
    enterPart({ ...WORKED_EXAMPLE, quantity: 8 });
    respond(debounce(), {
      ...quoteFor(),
      quantity: 8,
      priceBreak: {
        quantity: 10,
        perPartCost: '11.52',
        discountPercent: '10',
        savingsPercent: '10',
      },
    });

    expect(text('app-price-break-nudge')).toContain('Order 10 and pay $11.52 per part (save 10%)');
    click('app-price-break-nudge button');

    expect(query<HTMLInputElement>('#quantity')!.value).toBe('10');
    respond(debounce());
  });

  it('restores the configuration from the URL and keeps the URL up to date', () => {
    setup('/?material=pom&qty=25&l=50&w=40&h=20&lead=economy');

    expect(query<HTMLSelectElement>('#material')!.value).toBe('pom');
    const request = debounce();
    expect(request.request.body).toEqual({ ...WORKED_EXAMPLE, material: 'pom' });
    respond(request);
    expect(breakdownTotal()).toBe('$304.20');

    type('quantity', 12);
    expect(location.urlChanges.at(-1)).toBe(
      'replace: /?material=pom&qty=12&l=50&w=40&h=20&lead=economy',
    );
    respond(debounce());
  });

  it('lets the customer retry when the catalogue fails to load', () => {
    configure();
    http.expectOne('/api/catalogue').flush('down', { status: 503, statusText: 'Unavailable' });
    render();

    expect(text('[role="alert"]')).toContain("couldn't load the list of materials");
    click('[role="alert"] button');
    http.expectOne('/api/catalogue').flush(CATALOGUE);
    render();

    expect(queryAll('#material option')).toHaveLength(2);
  });
});
