import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { QuoteApiService, toApiError } from './quote-api.service';
import { ApiError } from './quote.models';
import { WORKED_EXAMPLE, quoteFor } from './testing';

describe('QuoteApiService', () => {
  let api: QuoteApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(QuoteApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('posts the configuration to /api/quotes', () => {
    let total: string | undefined;
    api.getQuote(WORKED_EXAMPLE).subscribe((quote) => (total = quote.options[1].total));

    const request = http.expectOne('/api/quotes');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(WORKED_EXAMPLE);
    request.flush(quoteFor());

    expect(total).toBe('338.00');
  });

  it('passes on the API error shape, field errors included', () => {
    let error: ApiError | undefined;
    api.getQuote(WORKED_EXAMPLE).subscribe({ error: (e) => (error = e) });

    const body = {
      error: {
        code: 'validation_error',
        message: 'The request has 1 problem.',
        fields: [{ field: 'dimensionsMm.height', message: 'Height can be at most 150 mm.' }],
      },
    };
    http.expectOne('/api/quotes').flush(body, { status: 422, statusText: 'Unprocessable' });

    expect(error).toEqual({ status: 422, ...body.error });
  });
});

describe('toApiError', () => {
  it('explains a network failure', () => {
    const error = toApiError(new HttpErrorResponse({ status: 0 }));
    expect(error.code).toBe('network_error');
    expect(error.fields).toEqual([]);
  });

  it('falls back to a generic message for unexpected bodies', () => {
    const error = toApiError(
      new HttpErrorResponse({ status: 502, error: '<html>Bad gateway</html>' }),
    );
    expect(error).toMatchObject({ status: 502, code: 'http_error' });
  });
});
