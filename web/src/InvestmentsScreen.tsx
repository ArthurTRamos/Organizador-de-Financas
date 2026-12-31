import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import type { InvestmentDetails, InvestmentPortfolio } from '../../shared/contracts.js';
import { isUnauthorized, messageFor, request } from './api.js';
import { BankOriginFilter, useBankConnections } from './BankFilter.js';
import { BankLogo } from './BankLogo.js';
import { CashFlowTotals } from './CashFlowTotals.js';
import { formatCivilDate, formatMoney } from './format.js';
import { InvestmentDialog, movementLabels, type InvestmentAction } from './InvestmentDialog.js';
import { ConnectedInvestments } from './OpenFinanceSections.js';
import { PeriodSelector, type PeriodSelection } from './PeriodSelector.js';

function useInvestmentQuery<T>(path: string, onSessionEnd: () => void) {
  const [result, setResult] = useState<{ path: string; data?: T; error?: string }>();
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    request<T>(path, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setResult({ path, data });
    }).catch((failure: unknown) => {
      if (controller.signal.aborted) return;
      if (isUnauthorized(failure)) onSessionEnd();
      else setResult((previous) => ({ path, data: previous?.path === path ? previous.data : undefined, error: messageFor(failure) }));
    });
    return () => controller.abort();
  }, [path, revision, onSessionEnd]);

  return {
    data: result?.path === path ? result.data : undefined,
    error: result?.path === path ? result.error : undefined,
    reload: () => setRevision((value) => value + 1),
  };
}

function QueryFeedback({ error, loading, onRetry }: { error?: string; loading: boolean; onRetry: () => void }) {
  if (error) {
    return (
      <div className="panel" role="alert">
        <p>{error}</p>
        <button type="button" className="text-button" onClick={onRetry}>Tentar novamente</button>
      </div>
    );
  }
  return loading ? <p className="muted" role="status">Carregando investimentos…</p> : null;
}

export function InvestmentsScreen({ onSessionEnd, ...selection }: PeriodSelection & { onSessionEnd: () => void }) {
  const [params, setParams] = useSearchParams();
  const bankItemId = params.get('banco') ?? '';
  const { banks } = useBankConnections(onSessionEnd);
  const bankById = new Map(banks.map((bank) => [bank.itemId, bank]));
  const query = new URLSearchParams({ period: selection.period, date: selection.date });
  if (bankItemId) query.set('bankItemId', bankItemId);
  const { data, error, reload } = useInvestmentQuery<InvestmentPortfolio>(`/investments?${query}`, onSessionEnd);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [success, setSuccess] = useState(false);
  const missingValuations = data?.investments.filter((investment) => !investment.latestValuation).length ?? 0;
  const hasValuations = data && data.investments.length > missingValuations;
  const selectedBank = banks.find((bank) => bank.itemId === bankItemId);

  function selectBank(nextBankId: string) {
    if (nextBankId) setParams({ banco: nextBankId }, { replace: true });
    else setParams({}, { replace: true });
  }

  return (
    <main className="dashboard">
      <header className="dashboard-header">
        <h1>Investimentos</h1>
        <button type="button" className="button primary" onClick={() => {
          setSuccess(false);
          setDialogOpen(true);
        }}>Nova aplicação</button>
      </header>
      <div className="period-row"><PeriodSelector {...selection} /></div>
      <BankOriginFilter banks={banks} selectedId={bankItemId} onChange={selectBank} />
      {success && <p className="feedback success" role="status">Aplicação cadastrada.</p>}
      <QueryFeedback error={error} loading={!data} onRetry={reload} />
      {data && (
        <>
          <CashFlowTotals cashFlow={data.cashFlow} />
          <section className="panel portfolio-summary" aria-labelledby="portfolio-value">
            <h2 id="portfolio-value">{selectedBank
              ? `Valor informado da carteira manual · ${selectedBank.displayName}`
              : 'Valor informado da carteira manual'}</h2>
            {hasValuations ? <strong>{formatMoney(data.reportedValueCents)}</strong> : <p>Sem posições registradas.</p>}
            {missingValuations > 0 && <p className="muted">Aplicações sem posição registrada: {missingValuations}</p>}
          </section>
          <section className="panel" aria-labelledby="investments-list">
            <h2 id="investments-list">Aplicações manuais</h2>
            {data.investments.length ? (
              <ul className="investment-list">
                {data.investments.map((investment) => {
                  const linkedBank = investment.bankItemId ? bankById.get(investment.bankItemId) : undefined;
                  return (
                    <li key={investment.id}>
                      <div className="bank-row">
                        <BankLogo
                          bankKey={linkedBank?.bankKey}
                          institution={linkedBank?.displayName ?? investment.institution}
                          size="sm"
                        />
                        <div>
                          <Link className="investment-name" to={`/investimentos/${investment.id}`}>{investment.name}</Link>
                          <p className="muted">
                            {investment.institution} · {investment.kind}
                            {linkedBank && linkedBank.displayName !== investment.institution && ` · ${linkedBank.displayName}`}
                          </p>
                        </div>
                      </div>
                      {investment.latestValuation ? (
                        <div className="investment-value">
                          <strong>{formatMoney(investment.latestValuation.amountCents)}</strong>
                          <time className="muted" dateTime={investment.latestValuation.valuedOn}>
                            {formatCivilDate(investment.latestValuation.valuedOn)}
                          </time>
                        </div>
                      ) : <p className="muted">Sem posição registrada</p>}
                    </li>
                  );
                })}
              </ul>
            ) : <p className="muted">{selectedBank ? 'Nenhuma aplicação manual vinculada a este banco.' : 'Nenhuma aplicação cadastrada.'}</p>}
          </section>
        </>
      )}
      <ConnectedInvestments onSessionEnd={onSessionEnd} selectedBankId={bankItemId || undefined} />
      {dialogOpen && (
        <InvestmentDialog action={{ type: 'create' }} banks={banks} defaultBankItemId={bankItemId || undefined} onSessionEnd={onSessionEnd}
          onClose={() => setDialogOpen(false)} onSaved={() => {
            setDialogOpen(false);
            reload();
            setSuccess(true);
          }} />
      )}
    </main>
  );
}

export function InvestmentDetailsScreen({ onSessionEnd }: { onSessionEnd: () => void }) {
  const { investmentId } = useParams();
  return investmentId ? <InvestmentHistoryScreen key={investmentId} investmentId={investmentId} onSessionEnd={onSessionEnd} /> : null;
}

function InvestmentHistoryScreen({ investmentId, onSessionEnd }: { investmentId: string; onSessionEnd: () => void }) {
  const { data, error, reload } = useInvestmentQuery<InvestmentDetails>(`/investments/${encodeURIComponent(investmentId)}`, onSessionEnd);
  const [action, setAction] = useState<InvestmentAction>();
  const [success, setSuccess] = useState('');
  const latestValuation = data?.valuations[0];
  const reportedReturn = data?.reportedReturn;

  function open(next: InvestmentAction) {
    setSuccess('');
    setAction(next);
  }

  return (
    <main className="dashboard">
      <Link className="investment-back" to="/investimentos">Voltar à carteira</Link>
      <QueryFeedback error={error} loading={!data} onRetry={reload} />
      {success && <p className="feedback success" role="status">{success}</p>}
      {data && (
        <>
          <header className="dashboard-header">
            <div>
              <h1>{data.name}</h1>
              <p className="muted">{data.institution} · {data.kind}</p>
            </div>
            <div className="investment-actions">
              <button className="button primary" type="button" onClick={() => open({ type: 'movement', kind: 'contribution' })}>
                Registrar aporte
              </button>
              <button className="button secondary" type="button" onClick={() => open({ type: 'movement', kind: 'redemption' })}>
                Registrar resgate
              </button>
              <button className="button secondary" type="button" onClick={() => open({ type: 'valuation' })}>
                Atualizar posição
              </button>
            </div>
          </header>
          <div className="investment-details-summary">
            <section className="panel portfolio-summary" aria-labelledby="current-valuation">
              <h2 id="current-valuation">Última posição informada</h2>
              {latestValuation ? (
                <>
                  <strong>{formatMoney(latestValuation.amountCents)}</strong>
                  <time className="muted" dateTime={latestValuation.valuedOn}>{formatCivilDate(latestValuation.valuedOn)}</time>
                </>
              ) : <p>Sem posição registrada</p>}
            </section>
            <section className="panel portfolio-summary" aria-labelledby="investment-return">
              <h2 id="investment-return">Rendimento entre posições</h2>
              {reportedReturn ? (
                <>
                  <strong>{formatMoney(reportedReturn.amountCents)}</strong>
                  <p className="muted">{formatCivilDate(reportedReturn.fromDate)} a {formatCivilDate(reportedReturn.toDate)}</p>
                </>
              ) : <p>Rendimento indisponível</p>}
            </section>
          </div>
          <section className="panel" aria-labelledby="investment-movements">
            <h2 id="investment-movements">Aportes e resgates</h2>
            {data.movements.length ? (
              <ul className="investment-list">
                {data.movements.map((entry) => (
                  <li key={entry.id}>
                    <div>
                      <strong>{movementLabels[entry.kind]} · {formatMoney(entry.amountCents)}</strong>
                      <p className="muted"><time dateTime={entry.occurredOn}>{formatCivilDate(entry.occurredOn)}</time></p>
                      {entry.description && <p>{entry.description}</p>}
                    </div>
                    <div className="investment-actions">
                      <button type="button" className="text-button" onClick={() => open({ type: 'movement', kind: entry.kind, entry })}>Editar</button>
                      <button type="button" className="text-button" onClick={() => open({
                        type: 'delete', collection: 'movements', id: entry.id, label: movementLabels[entry.kind],
                      })}>Excluir</button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="muted">Nenhum movimento registrado.</p>}
          </section>
          <section className="panel" aria-labelledby="investment-valuations">
            <h2 id="investment-valuations">Histórico de posições</h2>
            {data.valuations.length ? (
              <ul className="investment-list">
                {data.valuations.map((entry) => (
                  <li key={entry.id}>
                    <div>
                      <strong>{formatMoney(entry.amountCents)}</strong>
                      <p><time className="muted" dateTime={entry.valuedOn}>{formatCivilDate(entry.valuedOn)}</time></p>
                    </div>
                    <div className="investment-actions">
                      <button type="button" className="text-button" onClick={() => open({ type: 'valuation', entry })}>Editar</button>
                      <button type="button" className="text-button" onClick={() => open({
                        type: 'delete', collection: 'valuations', id: entry.id, label: 'posição',
                      })}>Excluir</button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="muted">Nenhuma posição registrada.</p>}
          </section>
        </>
      )}
      {action && (
        <InvestmentDialog key={action.type === 'valuation' ? action.entry?.id ?? 'new-valuation' : action.type}
          action={action} investmentId={investmentId} valuations={data?.valuations} onValuationConflict={reload}
          onEditValuation={(entry) => open({ type: 'valuation', entry })} onSessionEnd={onSessionEnd}
          onClose={() => setAction(undefined)} onSaved={() => {
            setSuccess(action.type === 'delete' ? 'Registro excluído.' : 'Registro salvo.');
            setAction(undefined);
            reload();
          }} />
      )}
    </main>
  );
}
