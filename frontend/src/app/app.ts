import { ChangeDetectionStrategy, Component } from '@angular/core';

import { QuotePage } from './quote/quote-page/quote-page';

@Component({
  selector: 'app-root',
  imports: [QuotePage],
  template: `
    <header>
      <h1>Instant quote</h1>
      <p>CNC-machined parts, priced as you type.</p>
    </header>
    <main>
      <app-quote-page />
    </main>
  `,
  styles: `
    :host {
      display: block;
      max-width: 64rem;
      margin: 0 auto;
      padding: 1.5rem 1rem 3rem;
    }
    header {
      margin-bottom: 1.5rem;
    }
    h1 {
      margin: 0;
    }
    header p {
      margin: 0.25rem 0 0;
      color: var(--muted);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {}
