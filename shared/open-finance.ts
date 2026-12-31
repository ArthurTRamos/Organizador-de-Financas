import type { Transaction } from './contracts.js';

export interface ConnectedMoney {
  cents: string;
  currency: string | null;
}

export interface ConnectedAccount {
  id: string;
  connectionId?: string;
  sourceInstitution?: string;
  bankKey?: string | null;
  sandbox?: boolean;
  name: string;
  type: 'bank' | 'card';
  balance: ConnectedMoney | null;
  reportedAt: string | null;
  brand: string | null;
  limit: ConnectedMoney | null;
  availableLimit: ConnectedMoney | null;
  dueOn: string | null;
}

export interface ConnectedInvestment {
  id: string;
  connectionId?: string;
  sourceInstitution?: string;
  bankKey?: string | null;
  sandbox?: boolean;
  name: string;
  institution: string | null;
  kind: string;
  status: string | null;
  netBalance: ConnectedMoney | null;
  grossAmount: ConnectedMoney | null;
  originalAmount: ConnectedMoney | null;
  valuedOn: string | null;
  dueOn: string | null;
  quantity: number | null;
  rate: number | null;
  rateType: string | null;
}

export interface ConnectedPositions {
  institution: string;
  connectionStatus: string;
  accounts: ConnectedAccount[];
  investments: ConnectedInvestment[];
}

export interface ConnectedCardMovement {
  id: string;
  cardName: string;
  connectionId?: string;
  sourceInstitution?: string;
  bankKey?: string | null;
  sandbox?: boolean;
  description: string;
  postedOn: string;
  amount: ConnectedMoney;
  direction: 'debit' | 'credit';
  kind: 'payment' | 'refund' | 'movement';
  status: string | null;
  installment: string | null;
  canConfirm: boolean;
  expenseId: string | null;
}

export interface ConnectedResult<T> {
  data: T;
  fetchedAt: string;
  stale: boolean;
  unavailableConnections?: string[];
}

export type CardPurchaseChoice = { categoryId: string } | { transactionId: string };

export interface CardPurchaseReview {
  candidates: Transaction[];
}

export interface BankConnection {
  itemId: string;
  institution: string;
  bankKey: string | null;
  displayName: string;
  status: string;
  executionStatus: string | null;
  sandbox: boolean;
  legacy: boolean;
  updatedAt: string;
  lifecycle: 'active' | 'disconnecting';
}

export interface BankConnectSession {
  id: string;
  accessToken: string;
  connectorIds: number[];
  includeSandbox: boolean;
  updateItem?: string;
}
