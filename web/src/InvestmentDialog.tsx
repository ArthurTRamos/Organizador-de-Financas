import { useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { dateInSaoPaulo, MAX_DESCRIPTION } from '../../shared/contracts.js';
import type {
  InvestmentMovement, InvestmentMovementType, InvestmentValuation,
} from '../../shared/contracts.js';
import type { BankConnection } from '../../shared/open-finance.js';
import { ApiError, isUnauthorized, messageFor, request } from './api.js';
import { formatCivilDate, readMoney } from './format.js';

export const movementLabels = { contribution: 'Aporte', redemption: 'Resgate' } as const;

export type InvestmentAction =
  | { type: 'create' }
  | { type: 'movement'; kind: InvestmentMovementType; entry?: InvestmentMovement }
  | { type: 'valuation'; entry?: InvestmentValuation }
  | { type: 'delete'; collection: 'movements' | 'valuations'; id: string; label: string };

const amountInput = (amount?: number) => amount === undefined ? '' : (amount / 100).toFixed(2).replace('.', ',');

function dialogTitle(action: InvestmentAction) {
  switch (action.type) {
    case 'create': return 'Nova aplicação';
    case 'movement': return action.entry ? 'Editar movimento' : `Registrar ${movementLabels[action.kind].toLowerCase()}`;
    case 'valuation': return action.entry ? 'Editar posição' : 'Atualizar posição';
    case 'delete': return `Excluir ${action.label.toLowerCase()}`;
  }
}

export function InvestmentDialog({
  action, investmentId, banks, defaultBankItemId, onClose, onSaved, onSessionEnd, valuations, onValuationConflict, onEditValuation,
}: {
  action: InvestmentAction;
  investmentId?: string;
  banks?: BankConnection[];
  defaultBankItemId?: string;
  onClose: () => void;
  onSaved: () => void;
  onSessionEnd: () => void;
  valuations?: InvestmentValuation[];
  onValuationConflict?: () => void;
  onEditValuation?: (entry: InvestmentValuation) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const submission = useRef<{ payload: string; key: string }>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [conflictingDate, setConflictingDate] = useState('');
  const [withValuation, setWithValuation] = useState(false);
  const today = dateInSaoPaulo();
  const title = dialogTitle(action);
  const entry = action.type === 'movement' || action.type === 'valuation' ? action.entry : undefined;
  const conflictingValuation = valuations?.find((position) => position.valuedOn === conflictingDate);
  const hasAmount = action.type === 'movement' || action.type === 'valuation' || withValuation;
  const apiPath = `/investments/${investmentId}`;

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => element.close();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const date = String(fields.get('date') ?? '');
    const amountCents = readMoney(String(fields.get('amount') ?? ''), action.type !== 'movement');
    setError('');
    setConflictingDate('');
    if (hasAmount && amountCents === undefined) {
      setError('Informe um valor válido com até duas casas decimais.');
      event.currentTarget.querySelector<HTMLInputElement>('[name=amount]')?.focus();
      return;
    }

    setPending(true);
    try {
      switch (action.type) {
        case 'create': {
          const bankItemId = String(fields.get('bankItemId') ?? '').trim();
          await request('/investments', { body: {
            name: fields.get('name'), institution: fields.get('institution'), kind: fields.get('kind'),
            ...(bankItemId && { bankItemId }),
            ...(withValuation && { initialValuation: { valuedOn: date, amountCents } }),
          } });
          break;
        }
        case 'movement': {
          const body = {
            kind: fields.get('kind') ?? action.kind, amountCents, occurredOn: date, description: fields.get('description'),
          };
          if (action.entry) {
            await request(`${apiPath}/movements/${action.entry.id}`, { method: 'PATCH', body });
          } else {
            const payload = JSON.stringify(body);
            if (submission.current?.payload !== payload) {
              const random = crypto.getRandomValues(new Uint8Array(16));
              const key = Array.from(random, (byte) => byte.toString(16).padStart(2, '0')).join('');
              submission.current = { payload, key };
            }
            await request(`${apiPath}/movements`, { body, requestId: submission.current.key });
          }
          break;
        }
        case 'valuation': {
          const body = { valuedOn: date, amountCents };
          if (action.entry) await request(`${apiPath}/valuations/${action.entry.id}`, { method: 'PATCH', body });
          else await request(`${apiPath}/valuations`, { body });
          break;
        }
        case 'delete':
          await request(`${apiPath}/${action.collection}/${action.id}`, { method: 'DELETE' });
          break;
      }
      onSaved();
    } catch (failure) {
      if (isUnauthorized(failure)) onSessionEnd();
      else {
        setError(messageFor(failure));
        if (failure instanceof ApiError && failure.code === 'valuation_date_conflict') {
          setConflictingDate(date);
          onValuationConflict?.();
        }
      }
    } finally {
      setPending(false);
    }
  }

  const dateValue = action.type === 'movement' ? action.entry?.occurredOn : action.type === 'valuation' ? action.entry?.valuedOn : undefined;

  return (
    <dialog ref={dialog} className="transaction-dialog" aria-labelledby="investment-dialog-title" onCancel={(event) => {
      event.preventDefault();
      if (!pending) onClose();
    }}>
      <header className="dialog-header">
        <h2 id="investment-dialog-title">{title}</h2>
        <button type="button" className="button secondary" onClick={onClose} disabled={pending}>Fechar</button>
      </header>
      <form className="form-stack" onSubmit={submit} onChange={() => { setError(''); setConflictingDate(''); }}>
        {action.type === 'create' && (
          <>
            <label className="field">Nome da aplicação<input name="name" maxLength={100} required autoFocus /></label>
            <div className="form-pair">
              <label className="field">Instituição<input name="institution" maxLength={100} required /></label>
              <label className="field">Tipo<input name="kind" maxLength={100} placeholder="Ex. CDB" required /></label>
            </div>
            {banks && banks.length > 0 && (
              <label className="field">Banco de origem (opcional)
                <select name="bankItemId" defaultValue={defaultBankItemId ?? ''} disabled={pending}>
                  <option value="">Sem vínculo com conexão bancária</option>
                  {banks.map((bank) => (
                    <option key={bank.itemId} value={bank.itemId}>
                      {bank.displayName}{bank.sandbox ? ' (Sandbox)' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="investment-checkbox">
              <input type="checkbox" checked={withValuation} onChange={(event) => setWithValuation(event.target.checked)} />
              Informar posição inicial
            </label>
          </>
        )}
        {action.type === 'movement' && action.entry && (
          <label className="field">Tipo de movimento
            <select name="kind" defaultValue={action.entry.kind}>
              <option value="contribution">Aporte</option>
              <option value="redemption">Resgate</option>
            </select>
          </label>
        )}
        {hasAmount && (
          <div className="form-pair">
            <label className="field">Valor
              <span className="amount-input">
                <span aria-hidden="true">R$</span>
                <input name="amount" inputMode="decimal" placeholder="0,00" maxLength={22}
                  defaultValue={amountInput(entry?.amountCents)} required autoFocus={action.type !== 'create'} />
              </span>
            </label>
            <label className="field">Data
              <input name="date" type="date" min="0001-01-01" max={today} defaultValue={dateValue ?? today} required />
            </label>
          </div>
        )}
        {action.type === 'movement' && (
          <label className="field">Descrição (opcional)
            <textarea name="description" maxLength={MAX_DESCRIPTION} defaultValue={action.entry?.description ?? ''} />
          </label>
        )}
        {action.type === 'delete' && <p>Confirme a exclusão deste registro. Os totais serão recalculados.</p>}
        {error && <p className="feedback error" role="alert">{error}</p>}
        {conflictingValuation && onEditValuation && (
          <button type="button" className="text-button" onClick={() => onEditValuation(conflictingValuation)}>
            Editar posição de {formatCivilDate(conflictingValuation.valuedOn)}
          </button>
        )}
        <div className="dialog-actions">
          {action.type === 'delete' && <button type="button" className="button secondary" onClick={onClose} disabled={pending} autoFocus>Cancelar</button>}
          <button type="submit" className="button primary" disabled={pending}>
            {pending ? 'Salvando…' : action.type === 'delete' ? 'Confirmar exclusão' : 'Salvar'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
