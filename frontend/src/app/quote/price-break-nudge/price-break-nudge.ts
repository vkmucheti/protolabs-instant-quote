import { CurrencyPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import { PriceBreak } from '../quote.models';

/** "Order 10 and pay $11.52 per part (save 10%)", with a button that applies it. */
@Component({
  selector: 'app-price-break-nudge',
  imports: [CurrencyPipe],
  template: `
    @let offer = priceBreak();
    <aside class="nudge" role="note">
      <span>
        Order {{ offer.quantity }} and pay {{ offer.perPartCost | currency: currency() }} per part
        (save {{ offer.savingsPercent }}%)
      </span>
      <button type="button" (click)="apply.emit(offer.quantity)">Order {{ offer.quantity }}</button>
    </aside>
  `,
  styles: `
    .nudge {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem 1rem;
      padding: 0.75rem 1rem;
      border-radius: 0.5rem;
      background: var(--highlight);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PriceBreakNudge {
  readonly priceBreak = input.required<PriceBreak>();
  readonly currency = input.required<string>();
  readonly apply = output<number>();
}
