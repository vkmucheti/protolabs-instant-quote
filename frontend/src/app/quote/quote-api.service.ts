import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, throwError } from 'rxjs';

import { ApiError, Catalogue, QuoteRequest, QuoteResponse } from './quote.models';

const API_BASE = '/api';

@Injectable({ providedIn: 'root' })
export class QuoteApiService {
  private readonly http = inject(HttpClient);

  getCatalogue(): Observable<Catalogue> {
    return this.http
      .get<Catalogue>(`${API_BASE}/catalogue`)
      .pipe(catchError((error) => throwError(() => toApiError(error))));
  }

  getQuote(request: QuoteRequest): Observable<QuoteResponse> {
    return this.http
      .post<QuoteResponse>(`${API_BASE}/quotes`, request)
      .pipe(catchError((error) => throwError(() => toApiError(error))));
  }
}

/** Turn any failure into the API's error shape, so callers handle one type. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof HttpErrorResponse) {
    const body = error.error?.error;
    if (body && typeof body.message === 'string') {
      return {
        status: error.status,
        code: body.code ?? 'error',
        message: body.message,
        fields: Array.isArray(body.fields) ? body.fields : [],
      };
    }
    if (error.status === 0) {
      return {
        status: 0,
        code: 'network_error',
        message: "We couldn't reach the pricing service. Check your connection and try again.",
        fields: [],
      };
    }
    return {
      status: error.status,
      code: 'http_error',
      message: 'Something went wrong while pricing your part. Please try again.',
      fields: [],
    };
  }
  return {
    status: 0,
    code: 'unknown',
    message: 'Something went wrong. Please try again.',
    fields: [],
  };
}
