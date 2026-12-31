/**
 * Propósito: Valida e envia o formulário de entrada ou despesa.
 * Fluxo: No painel, usa o catálogo compartilhado e devolve o lançamento à tela de resumo.
 */

import { useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { MovementType, NewTransaction, Transaction, TransactionCategory } from '../../shared/contracts.js';
import type { BankConnection } from '../../shared/open-finance.js';
import { dateInSaoPaulo, MAX_DESCRIPTION } from '../../shared/contracts.js';
import { isUnauthorized, messageFor, request } from './api.js';
import { readMoney } from './format.js';

/**
 * Restringe as categorias ao tipo selecionado e controla o envio do lançamento.
 * @param props Catálogo e estado de carregamento, além dos callbacks do painel.
 * @returns Diálogo acessível com formulário e feedback de envio.
 */
export function TransactionDialog({ banks, defaultBankItemId, categories, categoryError, onRetryCategories, onClose, onSaved, onSessionEnd }: {
  banks?: BankConnection[];
  defaultBankItemId?: string;
  categories?: TransactionCategory[];
  categoryError: string;
  onRetryCategories: () => void;
  onClose: () => void;
  onSaved: (transaction: Transaction) => void;
  onSessionEnd: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const lastSubmission = useRef<{ data: string; id: string }>(null);
  const [movementType, setMovementType] = useState<MovementType>('expense');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [amountError, setAmountError] = useState(false);

  // O diálogo deve fechar durante a desmontagem, antes da restauração do foco pelo painel.
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    element.querySelector<HTMLInputElement>('[name=amount]')?.focus();
    return () => element.close();
  }, []);

  /**
   * Converte os dados do formulário e envia o lançamento à API.
   * @param event Envio do formulário de lançamento.
   */
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !categories) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const amountCents = readMoney(String(values.get('amount') ?? ''));

    setError('');
    if (amountCents === undefined) {
      setAmountError(true);
      form.querySelector<HTMLInputElement>('[name=amount]')?.focus();
      return;
    }

    const rawBank = String(values.get('bankItemId') ?? '').trim();
    const body: NewTransaction = {
      movementType,
      amountCents,
      occurredOn: String(values.get('occurredOn') ?? ''),
      categoryId: String(values.get('categoryId') ?? ''),
      description: String(values.get('description') ?? '').trim(),
      ...(rawBank && { bankItemId: rawBank }),
    };
    const data = JSON.stringify(body);
    // Um reenvio dos mesmos dados reaproveita a chave mesmo após a perda da resposta.
    if (lastSubmission.current?.data !== data) {
      const random = crypto.getRandomValues(new Uint8Array(16));
      const id = Array.from(random, (byte) => byte.toString(16).padStart(2, '0')).join('');
      lastSubmission.current = { data, id };
    }
    setPending(true);
    try {
      onSaved(await request<Transaction>('/transactions', { body: { ...body }, requestId: lastSubmission.current.id }));
    } catch (error) {
      if (isUnauthorized(error)) onSessionEnd();
      else setError(messageFor(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog
      ref={dialog} className="transaction-dialog" aria-labelledby="expense-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onClose();
      }}
    >
      <header className="dialog-header">
        <div>
          <h2 id="expense-title">Novo lançamento</h2>
          <p className="muted">Registre uma entrada ou despesa na sua conta principal.</p>
        </div>
        <button className="button secondary" type="button" onClick={onClose} disabled={pending}>Fechar</button>
      </header>
      <form onSubmit={submit} className="form-stack">
        <label className="field">Tipo de lançamento
          <select value={movementType} disabled={pending} onChange={(event) => {
            setMovementType(event.target.value === 'income' ? 'income' : 'expense');
            setError('');
          }}>
            <option value="expense">Despesa</option>
            <option value="income">Entrada</option>
          </select>
        </label>
        <div className="form-pair">
          <label className="field">Valor
            <span className="amount-input">
              <span aria-hidden="true">R$</span>
              <input
                name="amount" inputMode="decimal" placeholder="0,00" required maxLength={22}
                aria-invalid={amountError || undefined}
                aria-describedby={amountError ? 'amount-error' : undefined}
                onChange={() => setAmountError(false)}
              />
            </span>
            {amountError && <span className="field-error" id="amount-error" role="alert">Informe um valor acima de zero com até duas casas decimais.</span>}
          </label>
          <label className="field">Data
            <input name="occurredOn" type="date" defaultValue={dateInSaoPaulo()} min="0001-01-01" max="9999-12-31" required />
          </label>
        </div>
        <div className="field">
          <label htmlFor="transaction-category">Categoria</label>
          <select id="transaction-category" key={movementType} name="categoryId" defaultValue=""
            required disabled={!categories || pending}>
            <option value="" disabled>{categories ? 'Selecione uma categoria' : categoryError ? 'Categorias indisponíveis' : 'Carregando categorias…'}</option>
            {categories?.filter((category) => category.kind === movementType).map((category) =>
              <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </div>
        {categoryError && (
          <div className="feedback error" role="alert">
            <p>{categoryError}</p>
            <button className="text-button" type="button" onClick={onRetryCategories}>Tentar novamente</button>
          </div>
        )}
        <label className="field">Descrição (opcional)
          <input name="description" placeholder={movementType === 'income' ? 'Ex. salário de dezembro' : 'Ex. compra no supermercado'}
            maxLength={MAX_DESCRIPTION} />
        </label>
        {banks && banks.length > 0 && (
          <label className="field">Banco de origem (opcional)
            <select name="bankItemId" defaultValue={defaultBankItemId ?? ''} disabled={pending}>
              <option value="">Sem banco específico</option>
              {banks.map((bank) => (
                <option key={bank.itemId} value={bank.itemId}>
                  {bank.displayName}{bank.sandbox ? ' (Sandbox)' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        {error && <p className="feedback error" role="alert">{error}</p>}
        <footer className="dialog-actions">
          <button className="button secondary" type="button" onClick={onClose} disabled={pending}>Cancelar</button>
          <button className="button primary" type="submit" disabled={pending || !categories}>
            {pending ? 'Salvando…' : 'Salvar lançamento'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
