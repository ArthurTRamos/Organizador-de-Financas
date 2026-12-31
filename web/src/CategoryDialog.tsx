/**
 * Propósito: Permite criar novas categorias e remover categorias existentes da conta do usuário.
 * Fluxo: Aberto a partir da Visão geral, atualiza o catálogo compartilhado pelo filtro e pelos formulários.
 */

import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import type { MovementType, TransactionCategory } from '../../shared/contracts.js';
import { isUnauthorized, messageFor, request } from './api.js';

const groups: Array<{ kind: MovementType; label: string }> = [
  { kind: 'expense', label: 'Despesas' },
  { kind: 'income', label: 'Entradas' },
];

export function CategoryDialog({ categories, onClose, onChanged, onSessionEnd }: {
  categories: TransactionCategory[];
  onClose: () => void;
  onChanged: (deletedId?: string) => void;
  onSessionEnd: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<MovementType>('expense');
  const [pending, setPending] = useState(false);
  const [deletingId, setDeletingId] = useState<string>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => element.close();
  }, []);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || pending || deletingId) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const created = await request<TransactionCategory>('/categories', {
        body: { name: trimmed, kind },
      });
      setName('');
      setNotice(`Categoria "${created.name}" criada.`);
      onChanged();
    } catch (failure) {
      if (isUnauthorized(failure)) onSessionEnd();
      else setError(messageFor(failure));
    } finally {
      setPending(false);
    }
  }

  async function remove(category: TransactionCategory) {
    if (pending || deletingId) return;
    setDeletingId(category.id);
    setError('');
    setNotice('');
    try {
      await request<void>('/categories/' + encodeURIComponent(category.id), { method: 'DELETE' });
      setNotice(`Categoria "${category.name}" removida.`);
      onChanged(category.id);
    } catch (failure) {
      if (isUnauthorized(failure)) onSessionEnd();
      else setError(messageFor(failure));
    } finally {
      setDeletingId(undefined);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="transaction-dialog"
      aria-labelledby="categories-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!pending && !deletingId) onClose();
      }}
    >
      <header className="dialog-header">
        <div>
          <h2 id="categories-dialog-title">Categorias</h2>
          <p className="muted">Crie novas categorias ou remova as que você não usa. Lançamentos antigos mantêm o histórico.</p>
        </div>
        <button type="button" className="button secondary" onClick={onClose} disabled={pending || Boolean(deletingId)}>
          Fechar
        </button>
      </header>
      <form className="form-stack" onSubmit={create}>
        <div className="form-pair">
          <label className="field">
            Nova categoria
            <input
              type="text"
              name="name"
              placeholder="Ex. Pets, Cursos, Freela"
              maxLength={60}
              required
              disabled={pending || Boolean(deletingId)}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="field">
            Tipo
            <select
              name="kind"
              value={kind}
              disabled={pending || Boolean(deletingId)}
              onChange={(event) => setKind(event.target.value === 'income' ? 'income' : 'expense')}
            >
              <option value="expense">Despesa</option>
              <option value="income">Entrada</option>
            </select>
          </label>
        </div>
        <div className="category-create-row">
          <button type="submit" className="button primary" disabled={pending || Boolean(deletingId) || !name.trim()}>
            {pending ? 'Adicionando…' : 'Adicionar categoria'}
          </button>
        </div>
      </form>
      {notice && <p className="feedback success" role="status">{notice}</p>}
      {error && <p className="feedback error" role="alert">{error}</p>}
      <div className="category-groups">
        {groups.map((group) => {
          const items = categories.filter((entry) => entry.kind === group.kind);
          return (
            <section key={group.kind} aria-labelledby={`category-group-${group.kind}`}>
              <h3 id={`category-group-${group.kind}`}>{group.label}</h3>
              {items.length ? (
                <ul className="category-manage-list">
                  {items.map((category) => (
                    <li key={category.id}>
                      <span>{category.name}</span>
                      <button
                        type="button"
                        className="text-button category-delete-button"
                        disabled={pending || Boolean(deletingId)}
                        aria-label={`Excluir categoria ${category.name}`}
                        onClick={() => void remove(category)}
                      >
                        {deletingId === category.id ? 'Removendo…' : 'Excluir'}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">Nenhuma categoria de {group.label.toLowerCase()}.</p>
              )}
            </section>
          );
        })}
      </div>
    </dialog>
  );
}
