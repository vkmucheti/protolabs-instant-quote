import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { LeadTimeQuote, QuoteResponse } from '../quote.models';

/** Line-by-line price for the selected lead time, exactly as the API calculated it. */
@Component({
  selector: 'app-price-breakdown',
  imports: [CurrencyPipe, DecimalPipe],
  templateUrl: './price-breakdown.html',
  styleUrl: './price-breakdown.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PriceBreakdown {
  readonly quote = input.required<QuoteResponse>();
  readonly option = input.required<LeadTimeQuote>();
}
