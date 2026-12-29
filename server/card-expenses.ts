import type { Transaction } from '../shared/contracts.js';
import type { CardPurchaseChoice } from '../shared/open-finance.js';

export interface CardSource {
  userId: string;
  itemId: string;
  cardId: string;
  sourceKey: string;
  externalId: string;
}

export interface CardPurchase {
  source: CardSource;
  amountCents: number;
  occurredOn: string;
  description: string;
}

export interface CardExpenseStore {
  cardLinks(userId: string, itemId: string, sources: CardSource[]): Promise<Array<CardSource & { transactionId: string }>>;
  cardExpenseCandidates(purchase: CardPurchase, startDate: string, endDate: string): Promise<Transaction[]>;
  confirmCardExpense(purchase: CardPurchase, choice: CardPurchaseChoice): Promise<Transaction | undefined>;
}
