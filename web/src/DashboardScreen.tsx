/**
 * Propósito: Exibe entradas e despesas e coordena a navegação, o filtro e os lançamentos.
 * Fluxo: Na interface autenticada, consulta a API e distribui os dados entre totais, gráficos e lista.
 */

import { useEffect, useRef, useState } from 'react';
import type { PeriodSummary, Transaction, TransactionCategory } from '../../shared/contracts.js';
import type { BankConnection } from '../../shared/open-finance.js';
import { isUnauthorized, messageFor, request } from './api.js';
import { BankOriginFilter, useBankConnections } from './BankFilter.js';
import { BankLogo } from './BankLogo.js';
import { CashFlowTotals } from './CashFlowTotals.js';
import { CategoryDialog } from './CategoryDialog.js';
import { DashboardCharts } from './DashboardCharts.js';
import { ConnectedDashboard } from './OpenFinanceSections.js';
import { PeriodSelector, type PeriodSelection } from './PeriodSelector.js';
import { TransactionDialog } from './TransactionDialog.js';
import { formatDay, formatMoney } from './format.js';

const categoryGroups = [
  { kind: 'income', label: 'Entradas' },
  { kind: 'expense', label: 'Despesas' },
] as const;

/**
 * Lista os lançamentos do período e identifica o sentido de cada valor.
 * @param props Lançamentos já filtrados e ordenados pela API.
 * @returns Lista com categoria, data e valor de cada lançamento.
 */
function TransactionList({ transactions, banks }: { transactions: Transaction[]; banks: BankConnection[] }) {
  const bankById = new Map(banks.map((bank) => [bank.itemId, bank]));
  return (
    <section className="panel" aria-labelledby="transaction-list-title">
      <h2 id="transaction-list-title">Lançamentos do período</h2>
      <ul className="transaction-list">
        {transactions.map((entry) => {
          const originBank = entry.bankItemId ? bankById.get(entry.bankItemId) : undefined;
          return (
            <li key={entry.id}>
              <strong className="transaction-name">{entry.description || entry.category.name}</strong>
              <span className="transaction-category muted">
                {entry.category.name}
                {entry.source === 'card' && ' · Cartão'}
                {originBank && (
                  <span className="bank-origin-inline transaction-bank">
                    {' · '}
                    <BankLogo bankKey={originBank.bankKey} institution={originBank.displayName} size="sm" />
                    {originBank.displayName}
                  </span>
                )}
              </span>
              <time className="transaction-date muted" dateTime={entry.occurredOn}>{formatDay(entry.occurredOn)}</time>
              <span className={`transaction-value ${entry.movementType}`}>
                {entry.movementType === 'income' ? '+' : '−'} {formatMoney(entry.amountCents)}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Coordena a consulta de lançamentos, o formulário e os estados do painel.
 * @param props Período compartilhado e callback de encerramento de sessão.
 * @returns Tela do painel por período com filtro de categoria.
 */
export function DashboardScreen({ period, date, onPeriodChange, onDateChange, onSessionEnd }:
  PeriodSelection & { onSessionEnd: () => void }) {
  const { banks } = useBankConnections(onSessionEnd);
  const [bankItemId, setBankItemId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [categories, setCategories] = useState<TransactionCategory[]>();
  const [categoryError, setCategoryError] = useState('');
  const [catalogRetry, setCatalogRetry] = useState(0);
  const [dashboard, setDashboard] = useState<PeriodSummary>();
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const launchButton = useRef<HTMLButtonElement>(null);
  const selectedBank = banks.find((bank) => bank.itemId === bankItemId);

  useEffect(() => {
    const controller = new AbortController();
    request<TransactionCategory[]>('/categories?movementType=all', { signal: controller.signal })
      .then((catalog) => {
        if (!controller.signal.aborted) setCategories(catalog);
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        if (isUnauthorized(failure)) onSessionEnd();
        else setCategoryError(messageFor(failure));
      });
    return () => controller.abort();
  }, [catalogRetry, onSessionEnd]);

  useEffect(() => {
    // Mudanças rápidas de período ou categoria não devem exibir respostas antigas.
    const controller = new AbortController();
    const query = new URLSearchParams({ period, date });
    if (categoryId) query.set('categoryId', categoryId);
    if (bankItemId) query.set('bankItemId', bankItemId);
    request<PeriodSummary>(`/dashboard?${query}`, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setDashboard(data);
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        if (isUnauthorized(failure)) onSessionEnd();
        else setError(messageFor(failure));
      });
    return () => controller.abort();
  }, [period, date, categoryId, bankItemId, refresh, onSessionEnd]);

  /** Retira os dados do recorte anterior durante a próxima consulta. */
  function clearSummary() {
    setSuccess('');
    setError('');
    setDashboard(undefined);
  }

  /** Recarrega o catálogo usado pelo filtro e pelo formulário. */
  function retryCategories() {
    setCategoryError('');
    setCatalogRetry((value) => value + 1);
  }

  /** Fecha o formulário e devolve o foco ao botão que o abriu. */
  function closeDialog() {
    setDialogOpen(false);
    requestAnimationFrame(() => launchButton.current?.focus());
  }

  /**
   * Abre o período do lançamento confirmado e remove um filtro que o ocultaria.
   * @param entry Lançamento persistido e devolvido pela API.
   */
  function transactionSaved(entry: Transaction) {
    clearSummary();
    onDateChange(entry.occurredOn);
    if (categoryId && categoryId !== entry.category.id) setCategoryId('');
    if (bankItemId && bankItemId !== (entry.bankItemId ?? '')) setBankItemId('');
    setRefresh((value) => value + 1);
    setSuccess(entry.movementType === 'income' ? 'Entrada registrada.' : 'Despesa registrada.');
    closeDialog();
  }

  return (
    <>
      <main className="dashboard">
        <header className="dashboard-header">
          <div>
            <h1>Visão geral</h1>
            <p className="muted">Acompanhe suas entradas e despesas.</p>
          </div>
          <button ref={launchButton} type="button" className="button primary" onClick={() => setDialogOpen(true)}>
            Novo lançamento
          </button>
        </header>
        <div className="period-row">
          <PeriodSelector period={period} date={date} onPeriodChange={(nextPeriod) => {
            if (nextPeriod === period) return;
            clearSummary();
            onPeriodChange(nextPeriod);
          }} onDateChange={(nextDate) => {
            if (nextDate === date) return;
            clearSummary();
            onDateChange(nextDate);
          }} />
          <div className="category-controls">
            <label className="field category-filter">Filtrar por categoria
              <select value={categoryId} disabled={!categories} onChange={(event) => {
                clearSummary();
                setCategoryId(event.target.value);
              }}>
                <option value="">Todas as categorias</option>
                {categoryGroups.map(({ kind, label }) => (
                  <optgroup key={kind} label={label}>
                    {categories?.filter((category) => category.kind === kind).map((category) => (
                      <option key={category.id} value={category.id}>{category.name}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="text-button manage-categories-button"
              disabled={!categories}
              onClick={() => setCategoriesOpen(true)}
            >
              Gerenciar categorias
            </button>
          </div>
        </div>
        <BankOriginFilter banks={banks} selectedId={bankItemId} onChange={(nextBankId) => {
          if (nextBankId === bankItemId) return;
          clearSummary();
          setBankItemId(nextBankId);
        }} />
        {categoryError && !dialogOpen && (
          <div className="feedback error" role="alert">
            <p>Não foi possível carregar as categorias.</p>
            <button type="button" className="text-button" onClick={retryCategories}>Recarregar categorias</button>
          </div>
        )}
        {success && <p role="status" className="feedback success">{success}</p>}
        {error && (
          <div className="panel" role="alert">
            <p>{error}</p>
            <button type="button" className="text-button" onClick={() => {
              setError('');
              setRefresh((value) => value + 1);
            }}>Tentar novamente</button>
          </div>
        )}
        {!dashboard && !error && <p role="status" className="muted">Carregando resumo…</p>}
        {dashboard && (
          <div className="dashboard-data">
            <section className="period-totals" aria-labelledby="totals-heading">
              <h2 id="totals-heading">Totais do período inteiro</h2>
              <div className="total-grid">
                <section className="total-card" aria-labelledby="income-heading">
                  <h3 id="income-heading">Entradas</h3>
                  <strong className="total-value">{formatMoney(dashboard.totals.incomeCents)}</strong>
                </section>
                <section className="total-card expense-total" aria-labelledby="expense-heading">
                  <h3 id="expense-heading">Despesas</h3>
                  <strong className="total-value">{formatMoney(dashboard.totals.expenseCents)}</strong>
                </section>
              </div>
            </section>
            <CashFlowTotals cashFlow={dashboard.cashFlow} />
            {dashboard.transactions.length > 0 ? (
              <>
                <DashboardCharts dashboard={dashboard} />
                <TransactionList transactions={dashboard.transactions} banks={banks} />
              </>
            ) : (
              <section className="panel">
                <h2>{selectedBank
                  ? `Nenhum lançamento de ${selectedBank.displayName} neste período`
                  : categoryId ? 'Nenhum lançamento nesta categoria e período' : 'Nenhum lançamento neste período'}</h2>
              </section>
            )}
          </div>
        )}
        <ConnectedDashboard period={period} date={date} selectedBankId={bankItemId || undefined} categories={categories} onSessionEnd={onSessionEnd} onConfirmed={(expense) => {
          clearSummary();
          onDateChange(expense.occurredOn);
          setCategoryId('');
          setRefresh((version) => version + 1);
          setSuccess('Despesa do cartão confirmada.');
        }} />
      </main>
      {dialogOpen && (
        <TransactionDialog banks={banks} defaultBankItemId={bankItemId || undefined} categories={categories} categoryError={categoryError} onRetryCategories={retryCategories}
          onClose={closeDialog} onSaved={transactionSaved} onSessionEnd={onSessionEnd} />
      )}
      {categoriesOpen && categories && (
        <CategoryDialog
          categories={categories}
          onClose={() => setCategoriesOpen(false)}
          onChanged={(deletedId) => {
            if (deletedId && deletedId === categoryId) {
              clearSummary();
              setCategoryId('');
            }
            setCatalogRetry((value) => value + 1);
          }}
          onSessionEnd={onSessionEnd}
        />
      )}
    </>
  );
}
