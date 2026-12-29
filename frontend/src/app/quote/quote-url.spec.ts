import { createQuoteForm } from './quote-form';
import { parseUrlState, toUrlQuery } from './quote-url';
import { WORKED_EXAMPLE } from './testing';

describe('quote URL state', () => {
  it('round-trips a configuration through the query string', () => {
    const value = createQuoteForm(WORKED_EXAMPLE).getRawValue();
    const query = toUrlQuery(value, 'expedited');

    expect(query).toBe('material=aluminium-6061&qty=25&l=50&w=40&h=20&lead=expedited');
    expect(parseUrlState(`?${query}`)).toEqual({ form: value, leadTime: 'expedited' });
  });

  it('ignores missing and non-numeric values', () => {
    expect(parseUrlState('l=abc&w=&qty=7')).toEqual({
      form: { quantity: 7, dimensionsMm: { length: null, width: null, height: null } },
      leadTime: null,
    });
  });

  it('leaves empty fields out of the URL', () => {
    const value = createQuoteForm({ material: 'pom' }).getRawValue();
    expect(toUrlQuery(value, null)).toBe('material=pom&qty=1');
  });
});
