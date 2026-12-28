import type { CashFlow } from '../../shared/contracts.js';
import { formatMoney } from './format.js';

export function CashFlowTotals({ cashFlow }: { cashFlow: CashFlow }) {
  return (
    <section className="cash-flow" aria-label="Fluxo de caixa do período">
      <dl className="cash-flow-grid panel">
        <div><dt>Aportes</dt><dd>{formatMoney(cashFlow.contributionCents)}</dd></div>
        <div><dt>Resgates</dt><dd>{formatMoney(cashFlow.redemptionCents)}</dd></div>
        <div><dt>Variação de caixa no período</dt><dd>{formatMoney(cashFlow.netCashChangeCents)}</dd></div>
      </dl>
    </section>
  );
}
