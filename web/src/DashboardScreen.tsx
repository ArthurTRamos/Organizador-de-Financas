/**
 * Propósito: Exibe o resumo mensal e coordena a navegação entre meses e o registro de despesas.
 * Fluxo: Na interface autenticada, consulta a API e distribui os dados entre total, gráficos e lista.
 */

import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { dateInSaoPaulo } from '../../shared/contracts.js';
import type { Dashboard, Expense, User } from '../../shared/contracts.js';
import { isUnauthorized, messageFor, request } from './api.js';
import { Brand } from './AuthScreen.js';
import { ExpenseCharts } from './ExpenseCharts.js';
import { ExpenseDialog } from './ExpenseDialog.js';
import { formatDay, formatMoney, formatMonth, stepMonth } from './format.js';

/**
 * Lista as despesas do mês com descrição ou nome da categoria como título.
 * @param props Despesas na ordem fornecida pelo resumo mensal.
 * @returns Lista com categoria, data e valor de cada lançamento.
 */
function ExpenseList({ expenses }: { expenses: Expense[] }) {
  return (
    <section className="panel expense-list-panel" aria-labelledby="expense-list-title">
      <h2 id="expense-list-title">Lançamentos do mês</h2>
      <ul className="expense-list">
        {expenses.map((expense) => (
          <li key={expense.id}>
            <strong className="expense-name">{expense.description || expense.category.name}</strong>
            <span className="expense-category muted">{expense.category.name}</span>
            <time className="expense-date muted" dateTime={expense.occurredOn}>{formatDay(expense.occurredOn)}</time>
            <span className="expense-value"><span aria-hidden="true">−</span> {formatMoney(expense.amountCents)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Oferece navegação mensal dentro do intervalo de anos aceito pela API.
 * @param props Mês ativo em YYYY-MM e callback que recebe o novo período.
 * @returns Controle de mês com opções de avanço e retorno.
 */
function MonthSelector({ month, onChange }: { month: string; onChange: (month: string) => void }) {
  return (
    <div className="month-selector" role="group" aria-label="Mês do resumo">
      <button type="button" aria-label="Mês anterior" disabled={month === '0001-01'}
        onClick={() => onChange(stepMonth(month, -1))}><span aria-hidden="true">‹</span></button>
      <span className="month-label" aria-live="polite">{formatMonth(month)}</span>
      <button type="button" aria-label="Próximo mês" disabled={month === '9999-12'}
        onClick={() => onChange(stepMonth(month, 1))}><span aria-hidden="true">›</span></button>
    </div>
  );
}

/**
 * Coordena a consulta do resumo mensal e a abertura do formulário de despesa.
 * @param props Usuário autenticado e callback de encerramento de sessão.
 * @returns Painel com o resumo, o histórico e os controles do período.
 */
export function DashboardScreen({ user, onSessionEnd }: { user: User; onSessionEnd: () => void }) {
  const [month, setMonth] = useState(() => dateInSaoPaulo().slice(0, 7));
  const [dashboard, setDashboard] = useState<Dashboard>();
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const launchButton = useRef<HTMLButtonElement>(null);
  const initials = user.name.split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join('').toLocaleUpperCase('pt-BR');

  useEffect(() => {
    // Uma consulta anterior não deve substituir o resumo quando o mês muda.
    const controller = new AbortController();
    request<Dashboard>(`/dashboard?month=${month}`, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setDashboard(data);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (isUnauthorized(error)) onSessionEnd();
        else setError(messageFor(error));
      });
    return () => controller.abort();
  }, [month, refresh, onSessionEnd]);

  /**
   * Seleciona outro período e limpa a exibição até a próxima consulta.
   * @param value Mês a exibir em YYYY-MM.
   */
  function changeMonth(value: string) {
    setSuccess('');
    setError('');
    setDashboard(undefined);
    setMonth(value);
  }

  /** Fecha o formulário e devolve o foco ao botão após a atualização da interface. */
  function closeDialog() {
    setDialogOpen(false);
    requestAnimationFrame(() => launchButton.current?.focus());
  }

  /**
   * Reconsulta o mês de ocorrência após o lançamento.
   * @param expense Despesa persistida e devolvida pela API.
   */
  function expenseSaved(expense: Expense) {
    changeMonth(expense.occurredOn.slice(0, 7));
    setRefresh((value) => value + 1);
    setSuccess('Despesa registrada.');
    closeDialog();
  }

  async function logout() {
    setLeaving(true);
    setLogoutError('');
    try {
      await request<void>('/auth/logout', { method: 'POST' });
      onSessionEnd();
    } catch (error) {
      setLogoutError(messageFor(error));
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
            <p className="muted">Acompanhe suas despesas do mês.</p>
          </div>
          <button ref={launchButton} type="button" className="button primary" onClick={() => setDialogOpen(true)}>
            Novo lançamento
          </button>
        </header>
        {logoutError && <p className="feedback error" role="alert">{logoutError}</p>}
        <div className="period-row">
          <MonthSelector month={month} onChange={changeMonth} />
        </div>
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
            <section className="total-card" aria-labelledby="total-heading">
              <h2 id="total-heading">Despesas do mês</h2>
              <strong className="total-value">{formatMoney(dashboard.totalCents)}</strong>
            </section>
            {dashboard.expenses.length > 0 ? (
              <>
                <ExpenseCharts dashboard={dashboard} />
                <ExpenseList expenses={dashboard.expenses} />
              </>
            ) : (
              <section className="panel empty-panel">
                <h2>Nenhuma despesa neste mês</h2>
                <p className="muted">Registre um lançamento para começar a acompanhar seus gastos.</p>
              </section>
            )}
          </div>
        )}
      </main>
      {dialogOpen && (
        <ExpenseDialog onClose={closeDialog} onSaved={expenseSaved} onSessionEnd={onSessionEnd} />
      )}
    </>
  );
}
