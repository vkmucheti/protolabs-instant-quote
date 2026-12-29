import { CurrencyPipe, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';

import { LeadTimeQuote } from '../quote.models';

/** The lead time options side by side, as a radio group the customer picks from. */
@Component({
  selector: 'app-lead-time-options',
  imports: [CurrencyPipe, DatePipe],
  templateUrl: './lead-time-options.html',
  styleUrl: './lead-time-options.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LeadTimeOptions {
  readonly options = input.required<LeadTimeQuote[]>();
  readonly currency = input.required<string>();
  readonly selected = model<string | null>(null);
}
