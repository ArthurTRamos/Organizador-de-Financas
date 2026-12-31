import type {
  CashFlow, DateRange, Investment, InvestmentDetails, InvestmentMovement, InvestmentPortfolio,
  InvestmentReturn, InvestmentValuation, MovementTotals, NewInvestmentMovement,
  NewInvestmentValuation, Transaction,
} from '../shared/contracts.js';

export type PortfolioInvestment = InvestmentPortfolio['investments'][number];
export type InvestmentHistory = Omit<InvestmentDetails, 'reportedReturn'>;
export type InvestmentCashMovement = Pick<InvestmentMovement, 'kind' | 'amountCents'>;

export interface PeriodActivity {
  transactions: Transaction[];
  investmentMovements: InvestmentCashMovement[];
}

export interface InvestmentPersistence {
  listInvestments(userId: string, bankItemId?: string): Promise<PortfolioInvestment[]>;
  findInvestment(userId: string, investmentId: string): Promise<Investment | undefined>;
  getInvestmentHistory(userId: string, investmentId: string): Promise<InvestmentHistory | undefined>;
  saveInvestment(userId: string, investment: Investment, initialValuation?: InvestmentValuation): Promise<PortfolioInvestment>;
  saveInvestmentMovement(
    userId: string, investmentId: string, accountId: string, movement: InvestmentMovement, requestId: string, requestPayload: string,
  ): Promise<{ id: string; requestPayload: string }>;
  updateInvestmentMovement(
    userId: string, investmentId: string, id: string, input: NewInvestmentMovement,
  ): Promise<InvestmentMovement | undefined>;
  deleteInvestmentMovement(userId: string, investmentId: string, id: string): Promise<boolean>;
  saveInvestmentValuation(userId: string, investmentId: string, valuation: InvestmentValuation): Promise<InvestmentValuation>;
  updateInvestmentValuation(
    userId: string, investmentId: string, id: string, input: NewInvestmentValuation,
  ): Promise<InvestmentValuation | undefined>;
  deleteInvestmentValuation(userId: string, investmentId: string, id: string): Promise<boolean>;
  readPeriodActivity(userId: string, bounds: DateRange, bankItemId?: string): Promise<PeriodActivity>;
}

function sumInvestmentMovements(movements: InvestmentCashMovement[]) {
  const totals = { contribution: 0n, redemption: 0n };
  for (const movement of movements) totals[movement.kind] += BigInt(movement.amountCents);
  return totals;
}

export function cashFlowFor(totals: MovementTotals, movements: InvestmentCashMovement[]): CashFlow {
  const { contribution, redemption } = sumInvestmentMovements(movements);
  return {
    contributionCents: contribution.toString(),
    redemptionCents: redemption.toString(),
    netCashChangeCents: (BigInt(totals.incomeCents) - BigInt(totals.expenseCents) - contribution + redemption).toString(),
  };
}

/** Compara os dois últimos fechamentos e desconta os fluxos de caixa entre eles. */
export function reportedReturnFor(history: InvestmentHistory): InvestmentReturn | null {
  const [latest, previous] = history.valuations;
  if (!latest || !previous) return null;
  const { contribution, redemption } = sumInvestmentMovements(history.movements.filter(
    ({ occurredOn }) => occurredOn > previous.valuedOn && occurredOn <= latest.valuedOn,
  ));
  return {
    fromDate: previous.valuedOn,
    toDate: latest.valuedOn,
    amountCents: (BigInt(latest.amountCents) - BigInt(previous.amountCents) - contribution + redemption).toString(),
  };
}
