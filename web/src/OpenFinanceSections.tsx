import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type { Period, Transaction, TransactionCategory } from '../../shared/contracts.js';
import type {
  CardPurchaseChoice, CardPurchaseReview, ConnectedAccount, ConnectedCardMovement, ConnectedMoney,
  ConnectedPositions, ConnectedResult,
} from '../../shared/open-finance.js';
import { ApiError, isUnauthorized, messageFor, request } from './api.js';
import { BankLogo } from './BankLogo.js';
import { formatCivilDate, formatMoney } from './format.js';

function showMoney(value: ConnectedMoney | null) {
  if (!value) return 'Não informado';
  if (value.currency === 'BRL') return formatMoney(value.cents);
  const amount = Number(value.cents) / 100;
  if (!value.currency) return new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 }).format(amount) + ' · moeda não informada';
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: value.currency, currencyDisplay: 'code' }).format(amount);
}

function totalsByCurrency(values: Array<ConnectedMoney | null>) {
  const sums = new Map<string, bigint>();
  for (const value of values) {
    if (value?.currency) sums.set(value.currency, (sums.get(value.currency) ?? 0n) + BigInt(value.cents));
  }
  return [...sums].map(([currency, cents]) => ({ currency, cents: cents.toString() }));
}

function useConnectedQuery<T>(
  path: string, basePath: string, onSessionEnd: () => void, period?: Period, date?: string, enabled = true,
) {
  const [state, setState] = useState<{ path: string; result?: ConnectedResult<T>; error?: string; hidden?: boolean }>();
  const [version, setVersion] = useState(0);
  const [pendingPath, setPendingPath] = useState<string>();
  const forcePath = useRef<string>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    const force = forcePath.current === path;
    forcePath.current = null;
    setPendingPath(path);
    const query = force
      ? request<ConnectedResult<T>>(basePath + '/refresh', { body: period && date ? { period, date } : {}, signal })
      : request<ConnectedResult<T>>(path, { signal });
    query.then((result) => {
      if (!signal.aborted) setState({ path, result });
    }).catch((failure: unknown) => {
      if (signal.aborted) return;
      if (isUnauthorized(failure)) onSessionEnd();
      else if (failure instanceof ApiError && failure.status === 404) setState({ path, hidden: true });
      else setState((previous) => ({ path, error: messageFor(failure), result: previous?.path === path ? previous.result : undefined }));
    }).finally(() => { if (!signal.aborted) setPendingPath(undefined); });
    return () => controller.abort();
  }, [path, basePath, onSessionEnd, version, period, date, enabled]);
  return {
    ...(state?.path === path ? state : undefined),
    pending: pendingPath === path,
    reload(force: boolean) {
      if (force) forcePath.current = path;
      setVersion((value) => value + 1);
    },
  };
}

const positionPath = '/open-finance/positions';
const movementsPath = '/open-finance/card-movements';

function SourceStatus({ result, error }: {
  result?: Pick<ConnectedResult<unknown>, 'fetchedAt' | 'stale' | 'unavailableConnections'>; error?: string;
}) {
  if (!result && !error) return null;
  return (
    <div className="connected-status">
      {result && <p className="muted">Última consulta em {new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo',
      }).format(new Date(result.fetchedAt))}.</p>}
      {result?.stale && <p role="status">A atualização falhou. Exibindo os últimos dados recebidos.</p>}
      {Boolean(result?.unavailableConnections?.length) && (
        <p role="status">Conexões temporariamente indisponíveis: {result?.unavailableConnections?.join(', ')}.</p>
      )}
      {error && <p className="feedback error" role="alert">{error}</p>}
    </div>
  );
}

function CurrencyTotals({ values }: { values: ConnectedMoney[] }) {
  return values.length
    ? <ul className="connected-values">{values.map((value) => <li key={value.currency}>{showMoney(value)}</li>)}</ul>
    : <p className="muted">Sem saldo informado por moeda.</p>;
}

function AccountRow({ account }: { account: ConnectedAccount }) {
  return (
    <li>
      <div className="bank-row">
        {account.sourceInstitution && (
          <BankLogo bankKey={account.bankKey} institution={account.sourceInstitution} size="sm" />
        )}
        <div>
          <strong>{account.name}</strong>
          {account.sourceInstitution && <p className="muted">{account.sourceInstitution}{account.sandbox && ' · Sandbox'}</p>}
          <p className="muted">{account.type === 'bank' ? 'Saldo bancário informado' : 'Saldo do cartão informado'}</p>
          {account.brand && <p className="muted">{account.brand}</p>}
        </div>
      </div>
      <div className="investment-value">
        <strong>{showMoney(account.balance)}</strong>
        {account.reportedAt && <time className="muted" dateTime={account.reportedAt}>{formatCivilDate(account.reportedAt)}</time>}
        {account.type === 'card' && (
          <dl className="connected-fields">
            {account.limit && <div><dt>Limite</dt><dd>{showMoney(account.limit)}</dd></div>}
            {account.availableLimit && <div><dt>Limite disponível</dt><dd>{showMoney(account.availableLimit)}</dd></div>}
            {account.dueOn && <div><dt>Vencimento informado</dt><dd>{formatCivilDate(account.dueOn)}</dd></div>}
          </dl>
        )}
      </div>
    </li>
  );
}

export function ConnectedDashboard({ period, date, selectedBankId, categories, onSessionEnd, onConfirmed }: {
  period: Period; date: string; selectedBankId?: string; categories?: TransactionCategory[]; onSessionEnd: () => void; onConfirmed: (expense: Transaction) => void;
}) {
  const positions = useConnectedQuery<ConnectedPositions>(positionPath, positionPath, onSessionEnd);
  const params = new URLSearchParams({ period, date });
  const movements = useConnectedQuery<ConnectedCardMovement[]>(movementsPath + '?' + params, movementsPath,
    onSessionEnd, period, date, Boolean(positions.result || positions.error));
  const [selection, setSelection] = useState<ConnectedCardMovement>();
  const [visible, setVisible] = useState(20);
  useEffect(() => { setVisible(20); }, [period, date, selectedBankId]);
  const snapshot = positions.result?.data;
  const visibleAccounts = snapshot?.accounts.filter((account) => !selectedBankId || account.connectionId === selectedBankId) ?? [];
  const visibleInvestments = snapshot?.investments.filter((entry) => !selectedBankId || entry.connectionId === selectedBankId) ?? [];
  const visibleMovements = movements.result?.data.filter((entry) => !selectedBankId || entry.connectionId === selectedBankId) ?? [];
  const headingInstitution = selectedBankId
    ? visibleAccounts[0]?.sourceInstitution ?? visibleInvestments[0]?.sourceInstitution ?? visibleMovements[0]?.sourceInstitution
    : snapshot?.institution;

  if (positions.hidden || (!snapshot && !positions.error)) return null;
  return (
    <section className="connected-section" aria-labelledby="connected-dashboard-title">
      <header className="connected-heading">
        <div><h2 id="connected-dashboard-title">Dados conectados</h2>
          {headingInstitution && <p className="muted">{headingInstitution}</p>}
        </div>
        <button type="button" className="button secondary" disabled={positions.pending || movements.pending} onClick={() => {
          positions.reload(true);
          movements.reload(true);
        }}>Atualizar dados conectados</button>
      </header>
      <SourceStatus result={positions.result} error={positions.error} />
      {snapshot && (
        <div className="connected-grid">
          <section className="panel" aria-labelledby="connected-accounts">
            <h3 id="connected-accounts">Contas e cartão</h3>
            <CurrencyTotals values={totalsByCurrency(visibleAccounts.filter((account) => account.type === 'bank' && !account.sandbox).map((account) => account.balance))} />
            {visibleAccounts.length ? <ul className="investment-list">{visibleAccounts.map((account) => (
              <AccountRow key={account.connectionId + '/' + account.id} account={account} />
            ))}</ul> : <p className="muted">{selectedBankId ? 'Nenhuma conta retornada por este banco.' : 'Nenhuma conta retornada pela conexão.'}</p>}
          </section>
          <section className="panel" aria-labelledby="connected-investment-total">
            <h3 id="connected-investment-total">Investimentos conectados · saldo líquido</h3>
            <CurrencyTotals values={totalsByCurrency(visibleInvestments.filter((entry) => !entry.sandbox).map((entry) => entry.netBalance))} />
            <Link to={selectedBankId ? `/investimentos?banco=${encodeURIComponent(selectedBankId)}` : '/investimentos'}>
              Ver aplicações conectadas
            </Link>
          </section>
        </div>
      )}
      <section className="panel" aria-labelledby="connected-card-movements">
        <h3 id="connected-card-movements">Movimentações do cartão</h3>
        <SourceStatus result={movements.result} error={movements.error} />
        {movements.pending && !movements.result && <p role="status">Carregando movimentações…</p>}
        {movements.result && (visibleMovements.length ? (
          <ul className="investment-list">
            {visibleMovements.slice(0, visible).map((entry) => (
              <li key={entry.connectionId + '/' + entry.id}>
                <div className="bank-row">
                  {entry.sourceInstitution && (
                    <BankLogo bankKey={entry.bankKey} institution={entry.sourceInstitution} size="sm" />
                  )}
                  <div>
                    <strong>{entry.description || 'Movimentação do cartão'}</strong>
                    <p className="muted">
                      {entry.cardName} · {formatCivilDate(entry.postedOn)}
                      {entry.sourceInstitution && ' · ' + entry.sourceInstitution}
                      {entry.sandbox && ' · Sandbox'}
                      {entry.installment && ' · Parcela ' + entry.installment}
                    </p>
                    <p className="muted">{entry.kind === 'payment' ? 'Pagamento de fatura' : entry.kind === 'refund' ? 'Estorno'
                      : entry.direction === 'credit' ? 'Crédito' : 'Débito'}{entry.status === 'PENDING' && ' · Pendente'}</p>
                  </div>
                </div>
                <div className="investment-value">
                  <strong>{entry.direction === 'credit' ? '+' : '−'} {showMoney(entry.amount)}</strong>
                  {entry.expenseId ? <span className="muted">Despesa confirmada</span> : entry.canConfirm && (
                    <button type="button" className="text-button" disabled={!categories} onClick={() => setSelection(entry)}>
                      Confirmar como despesa
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="muted">{selectedBankId ? 'Nenhuma movimentação do cartão neste banco e período.' : 'Nenhuma movimentação do cartão neste período.'}</p>)}
        {visibleMovements.length > visible && (
          <button type="button" className="text-button" onClick={() => setVisible((current) => current + 20)}>Mostrar mais</button>
        )}
      </section>
      {selection && categories && <CardConfirmDialog entry={selection} categories={categories}
        onClose={() => setSelection(undefined)} onSessionEnd={onSessionEnd} onSaved={(expense) => {
          setSelection(undefined);
          movements.reload(false);
          onConfirmed(expense);
        }} />}
    </section>
  );
}

const investmentStatuses: Record<string, string> = { ACTIVE: 'Ativa', PENDING: 'Pendente', TOTAL_WITHDRAWAL: 'Resgatada' };

export function ConnectedInvestments({ onSessionEnd, selectedBankId }: {
  onSessionEnd: () => void;
  selectedBankId?: string;
}) {
  const positions = useConnectedQuery<ConnectedPositions>(positionPath, positionPath, onSessionEnd);
  if (positions.hidden || (!positions.result && !positions.error)) return null;
  const allInvestments = positions.result?.data.investments;
  const investments = allInvestments?.filter((entry) => !selectedBankId || entry.connectionId === selectedBankId);
  const headingInstitution = selectedBankId
    ? investments?.[0]?.sourceInstitution
    : positions.result?.data.institution;
  return (
    <section className="panel connected-section" aria-labelledby="connected-investments">
      <header className="connected-heading">
        <div><h2 id="connected-investments">Aplicações conectadas</h2>
          {positions.result && <p className="muted">{headingInstitution ? headingInstitution + ' · ' : ''}Saldo líquido por moeda</p>}
        </div>
        <button type="button" className="button secondary" disabled={positions.pending}
          onClick={() => positions.reload(true)}>Atualizar dados conectados</button>
      </header>
      <SourceStatus result={positions.result} error={positions.error} />
      {investments && (
        <>
          <CurrencyTotals values={totalsByCurrency(investments.filter((entry) => !entry.sandbox).map((entry) => entry.netBalance))} />
          {investments.length ? <ul className="investment-list connected-positions">{investments.map((entry, index) => (
            <li key={entry.connectionId + '/' + (entry.id || index)}>
              <details>
                <summary>
                  <span className="bank-origin-inline">
                    {(entry.sourceInstitution || entry.institution) && (
                      <BankLogo bankKey={entry.bankKey} institution={entry.sourceInstitution || entry.institution || ''} size="sm" />
                    )}
                    <strong>{entry.name}</strong>
                  </span>
                  <span>{showMoney(entry.netBalance ?? entry.grossAmount)}
                    {!entry.netBalance && entry.grossAmount && ' · Valor bruto'}
                  </span>
                </summary>
                <p className="muted">{[
                  entry.sourceInstitution && entry.institution && entry.sourceInstitution !== entry.institution
                    ? `${entry.sourceInstitution} (${entry.institution})`
                    : entry.sourceInstitution || entry.institution,
                  entry.kind,
                  entry.status && (investmentStatuses[entry.status] ?? entry.status),
                  entry.sandbox && 'Sandbox',
                ].filter(Boolean).join(' · ')}</p>
                <dl className="connected-fields">
                  {entry.valuedOn && <div><dt>Posição em</dt><dd>{formatCivilDate(entry.valuedOn)}</dd></div>}
                  {entry.originalAmount && <div><dt>Valor originalmente aplicado</dt><dd>{showMoney(entry.originalAmount)}</dd></div>}
                  {entry.dueOn && <div><dt>Vencimento</dt><dd>{formatCivilDate(entry.dueOn)}</dd></div>}
                  {entry.quantity !== null && <div><dt>Quantidade</dt><dd>{entry.quantity.toLocaleString('pt-BR', { maximumFractionDigits: 8 })}</dd></div>}
                  {entry.rate !== null && <div><dt>Taxa informada</dt><dd>{entry.rate.toLocaleString('pt-BR')}{entry.rateType ? ' · ' + entry.rateType : ''}</dd></div>}
                </dl>
              </details>
            </li>
          ))}</ul> : <p className="muted">{selectedBankId ? 'Nenhuma aplicação retornada por este banco.' : 'Nenhuma aplicação retornada pela conexão.'}</p>}
        </>
      )}
    </section>
  );
}

function CardConfirmDialog({ entry, categories, onClose, onSaved, onSessionEnd }: {
  entry: ConnectedCardMovement; categories: TransactionCategory[]; onClose: () => void;
  onSaved: (expense: Transaction) => void; onSessionEnd: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [candidates, setCandidates] = useState<Transaction[]>();
  const [mode, setMode] = useState<'create' | 'link'>('create');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const path = movementsPath + '/' + encodeURIComponent(entry.id);
  const connectionId = entry.connectionId;

  useEffect(() => {
    dialog.current?.showModal();
    const controller = new AbortController();
    const reviewPath = path + '/review' + (connectionId ? '?' + new URLSearchParams({ connectionId }) : '');
    request<CardPurchaseReview>(reviewPath, { signal: controller.signal }).then(({ candidates: available }) => {
      if (controller.signal.aborted) return;
      setCandidates(available);
      if (available.length) setMode('link');
    }).catch((failure: unknown) => {
      if (controller.signal.aborted) return;
      if (isUnauthorized(failure)) onSessionEnd();
      else setError(messageFor(failure));
    });
    return () => controller.abort();
  }, [path, connectionId, onSessionEnd]);

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const choice: CardPurchaseChoice = mode === 'create'
      ? { categoryId: String(fields.get('categoryId') ?? '') }
      : { transactionId: String(fields.get('transactionId') ?? '') };
    setPending(true);
    setError('');
    try {
      const expense = await request<Transaction>(path + '/confirm', {
        body: { choice, connectionId, expected: { amountCents: Number(entry.amount.cents), postedOn: entry.postedOn } },
      });
      onSaved(expense);
    } catch (failure) {
      if (isUnauthorized(failure)) onSessionEnd();
      else setError(messageFor(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog ref={dialog} className="transaction-dialog" aria-labelledby="confirm-card-title" onCancel={(event) => {
      event.preventDefault();
      if (!pending) onClose();
    }}>
      <header className="dialog-header">
        <h2 id="confirm-card-title">Confirmar compra</h2>
        <button type="button" className="button secondary" disabled={pending} onClick={onClose}>Fechar</button>
      </header>
      <p>{entry.description || entry.cardName} · {showMoney(entry.amount)} · {formatCivilDate(entry.postedOn)}</p>
      <form className="form-stack" onSubmit={confirm}>
        {candidates && (
          <>
            <label className="field">Como registrar
              <select value={mode} onChange={(event) => setMode(event.target.value === 'link' ? 'link' : 'create')}>
                <option value="create">Criar despesa categorizada</option>
                <option value="link" disabled={!candidates.length}>Vincular despesa existente</option>
              </select>
            </label>
            {mode === 'create' ? (
              <label className="field">Categoria
                <select name="categoryId" defaultValue="" required>
                  <option value="" disabled>Selecione uma categoria</option>
                  {categories.filter(({ kind }) => kind === 'expense').map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>
            ) : (
              <label className="field">Despesa de mesmo valor
                <select name="transactionId" defaultValue="" required>
                  <option value="" disabled>Selecione uma despesa</option>
                  {candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>
                    {formatCivilDate(candidate.occurredOn)} · {candidate.description || candidate.category.name}
                    {candidate.source === 'card' ? ' · Já vinculada ao cartão' : ''}
                  </option>)}
                </select>
              </label>
            )}
            <p className="muted">A compra entra nas despesas do período. O pagamento da fatura fica no extrato.</p>
          </>
        )}
        {!candidates && !error && <p role="status">Buscando despesas de mesmo valor…</p>}
        {error && <p role="alert" className="feedback error">{error}</p>}
        <div className="dialog-actions">
          <button type="submit" className="button primary" disabled={pending || !candidates}>Confirmar despesa</button>
        </div>
      </form>
    </dialog>
  );
}
