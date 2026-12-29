import {
  AbstractControl,
  FormControl,
  FormGroup,
  ValidationErrors,
  Validators,
} from '@angular/forms';

import { QuoteRequest } from './quote.models';

/**
 * The form mirrors the request body's shape (material, quantity,
 * dimensionsMm.length …) so an API error for "dimensionsMm.height" maps
 * straight onto `form.get('dimensionsMm.height')`.
 *
 * Client-side validation only checks that the input is *well-formed*
 * (present, positive, whole number). Catalogue rules such as the maximum part
 * size or which materials exist belong to the API and are shown from its
 * field errors, so they are defined in one place.
 */
export type QuoteForm = FormGroup<{
  material: FormControl<string>;
  quantity: FormControl<number | null>;
  dimensionsMm: FormGroup<{
    length: FormControl<number | null>;
    width: FormControl<number | null>;
    height: FormControl<number | null>;
  }>;
}>;

export type QuoteFormValue = ReturnType<QuoteForm['getRawValue']>;

export const DIMENSION_FIELDS = ['length', 'width', 'height'] as const;
export type DimensionField = (typeof DIMENSION_FIELDS)[number];

export function positive(control: AbstractControl<number | null>): ValidationErrors | null {
  const value = control.value;
  return value === null || value > 0 ? null : { positive: true };
}

export function wholeNumber(control: AbstractControl<number | null>): ValidationErrors | null {
  const value = control.value;
  return value === null || Number.isInteger(value) ? null : { wholeNumber: true };
}

export function maxDecimals(places: number) {
  return (control: AbstractControl<number | null>): ValidationErrors | null => {
    const value = control.value;
    if (value === null) return null;
    const decimals = String(value).split('.')[1]?.length ?? 0;
    return decimals <= places ? null : { maxDecimals: { places } };
  };
}

function dimensionControl(value: number | null): FormControl<number | null> {
  return new FormControl(value, [Validators.required, positive, maxDecimals(2)]);
}

export function createQuoteForm(initial: Partial<QuoteFormValue> = {}): QuoteForm {
  const dims = initial.dimensionsMm;
  return new FormGroup({
    material: new FormControl(initial.material ?? '', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    quantity: new FormControl(initial.quantity ?? 1, [
      Validators.required,
      wholeNumber,
      Validators.min(1),
    ]),
    dimensionsMm: new FormGroup({
      length: dimensionControl(dims?.length ?? null),
      width: dimensionControl(dims?.width ?? null),
      height: dimensionControl(dims?.height ?? null),
    }),
  });
}

/** The request to price, or null while the form can't be priced yet. */
export function toQuoteRequest(form: QuoteForm): QuoteRequest | null {
  if (form.invalid) return null;
  const { material, quantity, dimensionsMm } = form.getRawValue();
  const { length, width, height } = dimensionsMm;
  if (quantity === null || length === null || width === null || height === null) return null;
  return { material, quantity, dimensionsMm: { length, width, height } };
}

const LABELS: Record<string, string> = {
  material: 'a material',
  quantity: 'a quantity',
  length: 'a length',
  width: 'a width',
  height: 'a height',
};

/** A message the customer can act on for the first client-side error on a control. */
export function clientErrorMessage(name: string, errors: ValidationErrors | null): string | null {
  if (!errors) return null;
  if (errors['required'])
    return name === 'material' ? 'Choose a material.' : `Enter ${LABELS[name]}.`;
  if (errors['positive']) return 'Must be greater than 0 mm.';
  if (errors['maxDecimals']) return `Use at most ${errors['maxDecimals'].places} decimal places.`;
  if (errors['wholeNumber']) return 'Enter a whole number of parts.';
  if (errors['min']) return 'Order at least 1 part.';
  return 'Check this value.';
}
