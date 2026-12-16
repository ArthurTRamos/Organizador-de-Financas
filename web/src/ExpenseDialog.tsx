/**
 * Propósito: Valida e envia o formulário de lançamento de despesa.
 * Fluxo: No painel, busca categorias na API e devolve a despesa registrada à tela de resumo.
 */

import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Category, Expense, NewExpense } from '../../shared/contracts.js';
import { dateInSaoPaulo, MAX_DESCRIPTION } from '../../shared/contracts.js';
import { isUnauthorized, messageFor, request } from './api.js';
import { readMoney } from './format.js';

/**
 * Carrega as categorias e controla o envio de uma nova despesa.
 * @param props Callbacks de fechamento, confirmação da despesa e fim da sessão.
 * @returns Diálogo acessível com formulário e feedback de envio.
 */
export function ExpenseDialog({ onClose, onSaved, onSessionEnd }: {
  onClose: () => void;
  onSaved: (expense: Expense) => void;
  onSessionEnd: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const lastSubmission = useRef<{ data: string; id: string }>(null);
  const [categories, setCategories] = useState<Category[]>();
  const [categoryError, setCategoryError] = useState('');
  const [retry, setRetry] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [amountError, setAmountError] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    element.querySelector<HTMLInputElement>('[name=amount]')?.focus();
    return () => element.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    request<Category[]>('/categories', { signal: controller.signal })
      .then(setCategories)
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (isUnauthorized(error)) onSessionEnd();
        else setCategoryError(messageFor(error));
      });
    return () => controller.abort();
  }, [retry, onSessionEnd]);

  /**
   * Converte os dados do formulário e envia a despesa à API.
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

    const body: NewExpense = {
      amountCents,
      occurredOn: String(values.get('occurredOn') ?? ''),
      categoryId: String(values.get('categoryId') ?? ''),
      description: String(values.get('description') ?? '').trim(),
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
      onSaved(await request<Expense>('/transactions', { body: { ...body }, requestId: lastSubmission.current.id }));
    } catch (error) {
      if (isUnauthorized(error)) onSessionEnd();
      else setError(messageFor(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog
      ref={dialog} className="expense-dialog" aria-labelledby="expense-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onClose();
      }}
    >
      <header className="dialog-header">
        <div>
          <h2 id="expense-title">Novo lançamento</h2>
          <p className="muted">Registre uma despesa na sua conta principal.</p>
        </div>
        <button className="button secondary" type="button" onClick={onClose} disabled={pending}>Fechar</button>
      </header>
      <form onSubmit={submit} className="form-stack">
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
        <label className="field">Categoria
          <select name="categoryId" defaultValue="" required disabled={!categories}>
            <option value="" disabled>{categories ? 'Selecione uma categoria' : categoryError ? 'Categorias indisponíveis' : 'Carregando categorias…'}</option>
            {categories?.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </label>
        {categoryError && (
          <div className="feedback error" role="alert">
            <p>{categoryError}</p>
            <button className="text-button" type="button" onClick={() => {
              setCategoryError('');
              setRetry((value) => value + 1);
            }}>Tentar novamente</button>
          </div>
        )}
        <label className="field">Descrição (opcional)
          <input name="description" placeholder="Ex. compra no supermercado" maxLength={MAX_DESCRIPTION} />
        </label>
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
