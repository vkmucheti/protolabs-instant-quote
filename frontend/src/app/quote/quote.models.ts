/**
 * Types for the pricing API. Money and other exact decimals arrive as strings
 * (e.g. "338.00"): the front end only ever displays them, it never does maths
 * on prices. All pricing rules live in the API.
 */

export type Money = string;

export interface Dimensions {
  length: number;
  width: number;
  height: number;
}

export interface QuoteRequest {
  material: string;
  quantity: number;
  dimensionsMm: Dimensions;
}

export interface Material {
  code: string;
  name: string;
  costPerCm3: string;
}

export interface LeadTime {
  code: string;
  name: string;
  multiplier: string;
  deliveryBusinessDays: number;
}

export interface Catalogue {
  currency: string;
  materials: Material[];
  leadTimes: LeadTime[];
  quantityDiscounts: { minQuantity: number; discountPercent: string }[];
  setupFee: Money;
  machiningCostPerPart: Money;
  maxSizeMm: { length: string; width: string; height: string };
}

export interface LineItem {
  code: string;
  label: string;
  amount: Money;
}

export interface LeadTimeQuote {
  leadTime: LeadTime;
  lineItems: LineItem[];
  total: Money;
  unitPrice: Money;
  /** ISO date, e.g. "2027-01-11". */
  deliveryDate: string;
}

export interface PriceBreak {
  quantity: number;
  perPartCost: Money;
  discountPercent: string;
  savingsPercent: string;
}

export interface QuoteResponse {
  currency: string;
  material: Material;
  quantity: number;
  volumeCm3: string;
  materialCostPerPart: Money;
  machiningCostPerPart: Money;
  perPartCost: Money;
  discountPercent: string;
  options: LeadTimeQuote[];
  priceBreak: PriceBreak | null;
}

export interface FieldError {
  /** Dotted path into the request, e.g. "dimensionsMm.height". */
  field: string;
  message: string;
}

/** The API's error shape, normalised so network failures look the same. */
export interface ApiError {
  status: number;
  code: string;
  message: string;
  fields: FieldError[];
}
