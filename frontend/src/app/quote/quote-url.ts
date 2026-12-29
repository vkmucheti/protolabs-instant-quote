import { QuoteFormValue } from './quote-form';

/**
 * The configuration lives in the URL's query string, so a refresh or a shared
 * link brings back the same part, and therefore the same price, with no
 * backend storage: e.g. ?material=pom&qty=25&l=50&w=40&h=20&lead=standard
 */
export interface UrlState {
  form: Partial<QuoteFormValue>;
  leadTime: string | null;
}

function numberParam(params: URLSearchParams, key: string): number | null {
  const raw = params.get(key);
  if (raw === null || raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export function parseUrlState(query: string): UrlState {
  const params = new URLSearchParams(query.startsWith('?') ? query.slice(1) : query);
  const form: Partial<QuoteFormValue> = {};
  const material = params.get('material');
  if (material) form.material = material;
  if (params.has('qty')) form.quantity = numberParam(params, 'qty');
  form.dimensionsMm = {
    length: numberParam(params, 'l'),
    width: numberParam(params, 'w'),
    height: numberParam(params, 'h'),
  };
  return { form, leadTime: params.get('lead') };
}

export function toUrlQuery(value: QuoteFormValue, leadTime: string | null): string {
  const params = new URLSearchParams();
  if (value.material) params.set('material', value.material);
  if (value.quantity !== null) params.set('qty', String(value.quantity));
  const { length, width, height } = value.dimensionsMm;
  if (length !== null) params.set('l', String(length));
  if (width !== null) params.set('w', String(width));
  if (height !== null) params.set('h', String(height));
  if (leadTime) params.set('lead', leadTime);
  return params.toString();
}
