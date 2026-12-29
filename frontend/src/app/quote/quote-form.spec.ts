import { clientErrorMessage, createQuoteForm, toQuoteRequest } from './quote-form';
import { WORKED_EXAMPLE } from './testing';

describe('quote form', () => {
  it('builds a request from a complete, valid form', () => {
    const form = createQuoteForm(WORKED_EXAMPLE);
    expect(toQuoteRequest(form)).toEqual(WORKED_EXAMPLE);
  });

  it('has nothing to price while a field is missing', () => {
    const form = createQuoteForm({
      ...WORKED_EXAMPLE,
      dimensionsMm: { length: 50, width: 40, height: null },
    });
    expect(toQuoteRequest(form)).toBeNull();
  });

  it.each([
    ['dimensionsMm.length', 0, 'positive'],
    ['dimensionsMm.width', -5, 'positive'],
    ['dimensionsMm.height', 1.234, 'maxDecimals'],
    ['quantity', 2.5, 'wholeNumber'],
    ['quantity', 0, 'min'],
  ])('rejects %s = %s (%s)', (path, value, errorKey) => {
    const form = createQuoteForm(WORKED_EXAMPLE);
    const control = form.get(path)!;
    control.setValue(value);

    expect(control.hasError(errorKey)).toBe(true);
    expect(toQuoteRequest(form)).toBeNull();
  });

  it('accepts decimal millimetres with up to two places', () => {
    const form = createQuoteForm(WORKED_EXAMPLE);
    form.get('dimensionsMm.length')!.setValue(12.75);
    expect(toQuoteRequest(form)?.dimensionsMm.length).toBe(12.75);
  });

  it('leaves catalogue rules such as the maximum size to the API', () => {
    const form = createQuoteForm(WORKED_EXAMPLE);
    form.get('dimensionsMm.height')!.setValue(9999);
    expect(toQuoteRequest(form)?.dimensionsMm.height).toBe(9999);
  });

  it.each([
    ['material', { required: true }, 'Choose a material.'],
    ['length', { required: true }, 'Enter a length.'],
    ['height', { positive: true }, 'Must be greater than 0 mm.'],
    ['width', { maxDecimals: { places: 2 } }, 'Use at most 2 decimal places.'],
    ['quantity', { wholeNumber: true }, 'Enter a whole number of parts.'],
    ['quantity', { min: { min: 1 } }, 'Order at least 1 part.'],
  ])('explains a %s error %o', (name, errors, message) => {
    expect(clientErrorMessage(name, errors)).toBe(message);
  });
});
