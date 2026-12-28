/**
 * Propósito: Exibe entradas e despesas e coordena a navegação, o filtro e os lançamentos.
 * Fluxo: Na interface autenticada, consulta a API e distribui os dados entre totais, gráficos e lista.
 */

import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router';
import { dateInSaoPaulo, PERIODS } from '../../shared/contracts.js';
import type { Period, PeriodSummary, Transaction, TransactionCategory, User } from '../../shared/contracts.js';
import { adjacentPeriod, periodBounds } from '../../shared/periods.js';
import { isUnauthorized, messageFor, request } from './api.js';
import { Brand } from './AuthScreen.js';
import { DashboardCharts } from './DashboardCharts.js';
import { TransactionDialog } from './TransactionDialog.js';
import { formatDay, formatMoney, formatPeriod, periodSelectionDate } from './format.js';

const periodLabels: Record<Period, string> = { day: 'Dia', week: 'Semana', month: 'Mês', year: 'Ano' };
const monthNames = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' });
const monthOptions = Array.from({ length: 12 }, (_, index) => ({
  value: String(index + 1).padStart(2, '0'),
  name: monthNames.format(new Date(Date.UTC(2000, index, 1))),
}));
const categoryGroups = [
  { kind: 'income', label: 'Entradas' },
  { kind: 'expense', label: 'Despesas' },
] as const;

/**
 * Lista os lançamentos do período e identifica o sentido de cada valor.
 * @param props Lançamentos já filtrados e ordenados pela API.
 * @returns Lista com categoria, data e valor de cada lançamento.
 */
function TransactionList({ transactions }: { transactions: Transaction[] }) {
  return (
    <section className="panel" aria-labelledby="transaction-list-title">
      <h2 id="transaction-list-title">Lançamentos do período</h2>
      <ul className="transaction-list">
        {transactions.map((entry) => (
          <li key={entry.id}>
            <strong className="transaction-name">{entry.description || entry.category.name}</strong>
            <span className="transaction-category muted">{entry.category.name}</span>
            <time className="transaction-date muted" dateTime={entry.occurredOn}>{formatDay(entry.occurredOn)}</time>
            <span className={`transaction-value ${entry.movementType}`}>
              {entry.movementType === 'income' ? '+' : '−'} {formatMoney(entry.amountCents)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Oferece troca de granularidade e navegação direta ou por intervalos adjacentes.
 * @param props Período, data de referência e callbacks de navegação.
 * @returns Controles do período e rótulo de seu intervalo civil.
 */
function PeriodSelector({ period, date, onPeriodChange, onDateChange }: {
  period: Period;
  date: string;
  onPeriodChange: (period: Period) => void;
  onDateChange: (date: string) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectionError, setSelectionError] = useState(false);
  const pickerButton = useRef<HTMLButtonElement>(null);
  const bounds = periodBounds(period, date);
  const previous = adjacentPeriod(bounds, -1);
  const next = adjacentPeriod(bounds, 1);
  const usesDate = period === 'day' || period === 'week';

  /**
   * Aplica a data do seletor e devolve o foco ao controle do período.
   * @param event Envio do formulário de seleção direta.
   */
  function selectDate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const selected = periodSelectionDate(period, {
      date: String(fields.get('date') ?? ''),
      year: String(fields.get('year') ?? ''),
      month: String(fields.get('month') ?? ''),
    });
    if (!selected) {
      setSelectionError(true);
      return;
    }
    onDateChange(selected);
    setPickerOpen(false);
    pickerButton.current?.focus();
  }

  return (
    <>
      <div className="period-options" role="group" aria-label="Agrupamento">
        {PERIODS.map((option) => (
          <button key={option} type="button" aria-pressed={option === period}
            onClick={() => { setSelectionError(false); onPeriodChange(option); }}>{periodLabels[option]}</button>
        ))}
      </div>
      <div className="period-navigation" role="group" aria-label="Período do resumo">
        <button type="button" aria-label="Período anterior" disabled={!previous}
          onClick={() => previous && onDateChange(previous)}><span aria-hidden="true">‹</span></button>
        <button ref={pickerButton} type="button" className="period-label" aria-expanded={pickerOpen}
          aria-controls={pickerOpen ? 'direct-period-picker' : undefined}
          aria-label={`Escolher período: ${formatPeriod(period, bounds)}`} onClick={() => {
            setSelectionError(false);
            setPickerOpen((open) => !open);
          }}><span>{formatPeriod(period, bounds)}</span> <span aria-hidden="true">▾</span></button>
        <button type="button" aria-label="Próximo período" disabled={!next}
          onClick={() => next && onDateChange(next)}><span aria-hidden="true">›</span></button>
      </div>
      {pickerOpen && (
        <form key={`${period}:${date}`} id="direct-period-picker" className="panel period-picker" aria-label="Escolher período"
          onSubmit={selectDate} onChange={() => setSelectionError(false)}>
          {usesDate ? (
            <label className="field">{period === 'week' ? 'Data na semana' : 'Data'}
              <input name="date" type="date" defaultValue={date} min="0001-01-01" max="9999-12-31" required />
            </label>
          ) : (
            <>
              {period === 'month' && (
                <div className="field">
                  <label htmlFor="picker-month">Mês</label>
                  <select id="picker-month" name="month" defaultValue={date.slice(5, 7)}>
                    {monthOptions.map(({ value, name }) => <option key={value} value={value}>{name}</option>)}
                  </select>
                </div>
              )}
              <label className="field">Ano
                <input name="year" type="number" min="1" max="9999" step="1" defaultValue={Number(date.slice(0, 4))} required />
              </label>
            </>
          )}
          <button type="submit" className="button primary">Aplicar período</button>
          {selectionError && <p className="field-error" role="alert">Selecione um período válido.</p>}
        </form>
      )}
    </>
  );
}

/**
 * Coordena a consulta de lançamentos, o formulário e os estados do painel.
 * @param props Usuário autenticado e callback de encerramento de sessão.
 * @returns Tela do painel por período com filtro de categoria.
 */
export function DashboardScreen({ user, onSessionEnd }: { user: User; onSessionEnd: () => void }) {
  const [date, setDate] = useState(dateInSaoPaulo);
  const [period, setPeriod] = useState<Period>('month');
  const [categoryId, setCategoryId] = useState('');
  const [categories, setCategories] = useState<TransactionCategory[]>();
  const [categoryError, setCategoryError] = useState('');
  const [catalogRetry, setCatalogRetry] = useState(0);
  const [dashboard, setDashboard] = useState<PeriodSummary>();
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const launchButton = useRef<HTMLButtonElement>(null);
  const initials = user.name.split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join('').toLocaleUpperCase('pt-BR');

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
  }, [period, date, categoryId, refresh, onSessionEnd]);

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
    setDate(entry.occurredOn);
    if (categoryId && categoryId !== entry.category.id) setCategoryId('');
    setRefresh((value) => value + 1);
    setSuccess(entry.movementType === 'income' ? 'Entrada registrada.' : 'Despesa registrada.');
    closeDialog();
  }

  /** Revoga a sessão no servidor e devolve o controle às rotas públicas. */
  async function logout() {
    setLeaving(true);
    setLogoutError('');
    try {
      await request<void>('/auth/logout', { method: 'POST' });
      onSessionEnd();
    } catch (failure) {
      setLogoutError(messageFor(failure));
    } finally {
      setLeaving(false);
    }
  }

  return (
    <>
      <header className="app-header">
        <nav className="app-nav" aria-label="Navegação principal">
          <Link to="/visao-geral" className="brand-link" aria-label="Clara, visão geral"><Brand /></Link>
          <Link to="/visao-geral" className="nav-current" aria-current="page">Visão geral</Link>
          <div className="nav-profile">
            <span className="avatar" title={user.name} aria-label={user.name}>{initials}</span>
            <button type="button" className="text-button" onClick={logout} disabled={leaving}>
              {leaving ? 'Saindo…' : 'Sair'}
            </button>
          </div>
        </nav>
      </header>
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
        {logoutError && <p className="feedback error" role="alert">{logoutError}</p>}
        <div className="period-row">
          <PeriodSelector period={period} date={date} onPeriodChange={(nextPeriod) => {
            if (nextPeriod === period) return;
            clearSummary();
            setPeriod(nextPeriod);
          }} onDateChange={(nextDate) => {
            if (nextDate === date) return;
            clearSummary();
            setDate(nextDate);
          }} />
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
        </div>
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
            {dashboard.transactions.length > 0 ? (
              <>
                <DashboardCharts dashboard={dashboard} />
                <TransactionList transactions={dashboard.transactions} />
              </>
            ) : (
              <section className="panel">
                <h2>{categoryId ? 'Nenhum lançamento nesta categoria e período' : 'Nenhum lançamento neste período'}</h2>
              </section>
            )}
          </div>
        )}
      </main>
      {dialogOpen && (
        <TransactionDialog categories={categories} categoryError={categoryError} onRetryCategories={retryCategories}
          onClose={closeDialog} onSaved={transactionSaved} onSessionEnd={onSessionEnd} />
      )}
    </>
  );
}
