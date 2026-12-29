import { Catalogue, QuoteRequest, QuoteResponse } from './quote.models';

/** Shared fixtures for specs, shaped like real API responses. */

export const CATALOGUE: Catalogue = {
  currency: 'USD',
  materials: [
    { code: 'aluminium-6061', name: 'Aluminium 6061', costPerCm3: '0.12' },
    { code: 'pom', name: 'POM (Delrin)', costPerCm3: '0.06' },
  ],
  leadTimes: [
    { code: 'economy', name: 'Economy', multiplier: '0.9', deliveryBusinessDays: 10 },
    { code: 'standard', name: 'Standard', multiplier: '1.0', deliveryBusinessDays: 5 },
    { code: 'expedited', name: 'Expedited', multiplier: '1.5', deliveryBusinessDays: 2 },
  ],
  quantityDiscounts: [
    { minQuantity: 1, discountPercent: '0' },
    { minQuantity: 10, discountPercent: '10' },
    { minQuantity: 100, discountPercent: '20' },
  ],
  setupFee: '50.00',
  machiningCostPerPart: '8.00',
  maxSizeMm: { length: '400', width: '400', height: '150' },
};

export const WORKED_EXAMPLE: QuoteRequest = {
  material: 'aluminium-6061',
  quantity: 25,
  dimensionsMm: { length: 50, width: 40, height: 20 },
};

/** The API's answer for the assignment's worked example. */
export function quoteFor(request: QuoteRequest = WORKED_EXAMPLE): QuoteResponse {
  const base = [
    { code: 'parts', label: 'Parts (25 × 12.80)', amount: '320.00' },
    { code: 'quantity_discount', label: 'Quantity discount (10%)', amount: '-32.00' },
    { code: 'setup_fee', label: 'Setup fee', amount: '50.00' },
  ];
  return {
    currency: 'USD',
    material: CATALOGUE.materials[0],
    quantity: request.quantity,
    volumeCm3: '40',
    materialCostPerPart: '4.80',
    machiningCostPerPart: '8.00',
    perPartCost: '12.80',
    discountPercent: '10',
    options: [
      {
        leadTime: CATALOGUE.leadTimes[0],
        lineItems: [
          ...base,
          { code: 'lead_time', label: 'Economy lead time (×0.9)', amount: '-33.80' },
        ],
        total: '304.20',
        unitPrice: '12.17',
        deliveryDate: '2027-01-18',
      },
      {
        leadTime: CATALOGUE.leadTimes[1],
        lineItems: base,
        total: '338.00',
        unitPrice: '13.52',
        deliveryDate: '2027-01-11',
      },
      {
        leadTime: CATALOGUE.leadTimes[2],
        lineItems: [
          ...base,
          { code: 'lead_time', label: 'Expedited lead time (×1.5)', amount: '169.00' },
        ],
        total: '507.00',
        unitPrice: '20.28',
        deliveryDate: '2027-01-06',
      },
    ],
    priceBreak: null,
  };
}
