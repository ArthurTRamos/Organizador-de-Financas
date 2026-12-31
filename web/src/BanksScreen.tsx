import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import type { ConnectEventPayload } from 'react-pluggy-connect';
import { BANK_CATALOG } from '../../shared/banks.js';
import type { BankConnection, BankConnectSession } from '../../shared/open-finance.js';
import { ApiError, isUnauthorized, messageFor, request } from './api.js';
import { BankLogo } from './BankLogo.js';

const PluggyConnect = lazy(() => import('react-pluggy-connect').then(({ PluggyConnect }) => ({ default: PluggyConnect })));

function connectionLabel(connection: BankConnection) {
  if (connection.lifecycle === 'disconnecting') return 'Desconexão pendente';
  if (connection.executionStatus === 'USER_AUTHORIZATION_REVOKED' ||
    connection.executionStatus === 'USER_AUTHORIZATION_EXPIRED') return 'Autorização precisa ser renovada';
  switch (connection.status) {
    case 'UPDATED': return 'Conectado';
    case 'UPDATING': return 'Aguardando dados do banco';
    case 'WAITING_USER_ACTION':
    case 'WAITING_USER_INPUT': return 'Aguardando autorização';
    case 'LOGIN_ERROR':
    case 'OUTDATED': return 'Precisa de atenção';
    default: return 'Aguardando atualização';
  }
}

export function BanksScreen({ onSessionEnd }: { onSessionEnd: () => void }) {
  const [params, setParams] = useSearchParams();
  const attemptId = params.get('conexao');
  const [connections, setConnections] = useState<BankConnection[]>();
  const [sandbox, setSandbox] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [session, setSession] = useState<BankConnectSession>();
  const [importing, setImporting] = useState(false);
  const [editingBank, setEditingBank] = useState<BankConnection>();
  const [disconnect, setDisconnect] = useState<BankConnection>();
  const [deleting, setDeleting] = useState(false);
  const [reload, setReload] = useState(0);
  const registered = useRef<string | null>(null);
  const registering = useRef<Promise<BankConnection> | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    request<{ connections: BankConnection[]; includeSandbox: boolean }>('/banks', { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) {
          setConnections(data.connections);
          setSandbox(data.includeSandbox);
        }
      }).catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        if (isUnauthorized(failure)) onSessionEnd();
        else setError(messageFor(failure));
      });
    return () => controller.abort();
  }, [reload, onSessionEnd]);

  useEffect(() => {
    if (!attemptId || session) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let retries = 0;

    async function resume() {
      try {
        const { connection } = await request<{ connection: BankConnection | null }>(
          '/banks/connect/' + encodeURIComponent(attemptId!), { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        if (connection?.status === 'UPDATED') {
          setNotice(connection.displayName + ' conectado.');
          setReload((value) => value + 1);
          setParams({}, { replace: true });
          return;
        }
        setNotice(connection ? connectionLabel(connection) + '.' : 'Aguardando confirmação da Pluggy.');
        if (retries++ < 5) timer = setTimeout(resume, 4000);
      } catch (failure) {
        if (controller.signal.aborted) return;
        if (isUnauthorized(failure)) onSessionEnd();
        else if (failure instanceof ApiError && failure.status === 404) {
          setNotice('Esta tentativa de conexão não está mais disponível.');
          setParams({}, { replace: true });
        } else setError(messageFor(failure));
      }
    }
    void resume();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [attemptId, session, onSessionEnd, setParams]);

  useEffect(() => {
    if (disconnect) dialog.current?.showModal();
  }, [disconnect]);

  async function start(itemId?: string) {
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const opened = await request<BankConnectSession>('/banks/connect', { body: itemId ? { itemId } : {} });
      registered.current = null;
      registering.current = null;
      setSession(opened);
      setParams({ conexao: opened.id }, { replace: true });
    } catch (failure) {
      if (isUnauthorized(failure)) onSessionEnd();
      else setError(messageFor(failure));
    } finally {
      setLoading(false);
    }
  }

  function record(itemId: string) {
    if (!session) return Promise.reject(new Error('Sessão de conexão encerrada.'));
    if (registering.current) return registering.current;
    const pending = request<BankConnection>('/banks/connect/' + session.id, { body: { itemId } });
    registering.current = pending;
    void pending.then(() => {
      registered.current = itemId;
      setReload((value) => value + 1);
    }).catch(() => {}).finally(() => {
      if (registering.current === pending) registering.current = null;
    });
    return pending;
  }

  function onEvent(event: ConnectEventPayload) {
    if (event.event !== 'ITEM_RESPONSE' || !event.item?.id || registered.current) return;
    void record(event.item.id).catch(() => {});
  }

  async function success(itemId: string) {
    try {
      if (registering.current) await registering.current;
      const bank = await record(itemId);
      setSession(undefined);
      if (bank.status === 'UPDATED') setParams({}, { replace: true });
      setNotice(bank.status === 'UPDATED' ? bank.displayName + ' conectado.' : connectionLabel(bank) + '.');
    } catch (failure) {
      if (isUnauthorized(failure)) onSessionEnd();
      else setError(messageFor(failure));
      setSession(undefined);
    }
  }

  async function disconnectBank() {
    if (!disconnect || deleting) return;
    setDeleting(true);
    setError('');
    try {
      await request<void>('/banks/' + encodeURIComponent(disconnect.itemId), { method: 'DELETE' });
      setNotice(disconnect.displayName + ' desconectado.');
    } catch (failure) {
      if (isUnauthorized(failure)) onSessionEnd();
      else setError(messageFor(failure));
    } finally {
      setReload((value) => value + 1);
      setDisconnect(undefined);
      setDeleting(false);
    }
  }

  return <main className="dashboard">
    <header className="dashboard-header">
      <div><h1>Bancos</h1><p className="muted">Administre o acesso às suas contas via Pluggy.</p></div>
      {connections && <div className="investment-actions">
        <button className="button secondary" type="button" disabled={loading || Boolean(session)} onClick={() => setImporting(true)}>
          Importar conexão existente
        </button>
        <button className="button primary" type="button" disabled={loading || Boolean(session)} onClick={() => void start()}>
          Conectar banco
        </button>
      </div>}
    </header>
    {notice && <p className="feedback success" role="status">{notice}</p>}
    {error && <p className="feedback error" role="alert">{error}</p>}
    {!connections && !error && <p role="status">Carregando bancos…</p>}
    {connections && <section className="panel" aria-labelledby="bank-connections">
      <h2 id="bank-connections">Conexões</h2>
      {connections.length ? <ul className="investment-list">{connections.map((bank) => (
        <li key={bank.itemId}>
          <div className="bank-row">
            <BankLogo bankKey={bank.bankKey} institution={bank.displayName} size="md" />
            <div>
              <strong>{bank.displayName}</strong>
              <p className="muted">
                {connectionLabel(bank)}
                {bank.sandbox ? ' · Sandbox' : bank.legacy ? ' · Conexão direta' : ' · Open Finance'}
                {bank.displayName !== bank.institution && ` · via ${bank.institution}`}
              </p>
              <p className="muted">Atualização em {new Intl.DateTimeFormat('pt-BR', {
                dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo',
              }).format(new Date(bank.updatedAt))}</p>
              {bank.legacy && bank.status !== 'UPDATED' && <p>Renove a autorização no provedor de origem.</p>}
            </div>
          </div>
          <div className="investment-actions">
            {bank.lifecycle === 'active' && (
              <button type="button" className="button secondary" onClick={() => setEditingBank(bank)}>
                {bank.bankKey ? 'Alterar banco' : 'Identificar banco'}
              </button>
            )}
            {!bank.legacy && bank.lifecycle === 'active' && (!bank.sandbox || sandbox) && (
              <button type="button" className="button secondary" disabled={loading || Boolean(session)}
                onClick={() => void start(bank.itemId)}>Reconectar</button>
            )}
            <button type="button" className="button secondary" onClick={() => setDisconnect(bank)}>
              {bank.lifecycle === 'disconnecting' ? 'Tentar desconectar novamente' : 'Desconectar'}
            </button>
          </div>
        </li>
      ))}</ul> : <p>Nenhum banco conectado.</p>}
    </section>}
    {session && (
      <Suspense fallback={<p role="status">Carregando Pluggy Connect…</p>}>
        <PluggyConnect
          connectToken={session.accessToken} includeSandbox={session.includeSandbox}
          countries={['BR']} connectorIds={session.updateItem ? undefined : session.connectorIds} updateItem={session.updateItem}
          onEvent={onEvent}
          onSuccess={({ item }) => success(item.id)}
          onClose={() => {
            setSession(undefined);
            if (!registered.current && !registering.current) setParams({}, { replace: true });
          }}
          onError={() => {
            setError('A Pluggy não conseguiu concluir a conexão. Confira a autorização e tente novamente.');
          }}
        />
      </Suspense>
    )}
    {disconnect && <dialog ref={dialog} className="transaction-dialog" aria-labelledby="disconnect-title" onCancel={(event) => {
      event.preventDefault();
      if (!deleting) setDisconnect(undefined);
    }}>
      <header className="dialog-header"><h2 id="disconnect-title">Desconectar {disconnect.displayName}?</h2></header>
      <p>O acesso a esta conexão será revogado. As despesas já registradas continuam no histórico.</p>
      <div className="dialog-actions">
        <button type="button" className="button secondary" disabled={deleting} onClick={() => setDisconnect(undefined)}>Cancelar</button>
        <button type="button" className="button primary" disabled={deleting}
          onClick={() => void disconnectBank()}>Confirmar desconexão</button>
      </div>
    </dialog>}
    {editingBank && <AssignBankDialog bank={editingBank} onSessionEnd={onSessionEnd} onClose={() => setEditingBank(undefined)}
      onSaved={(updated) => {
        setEditingBank(undefined);
        setNotice('Banco definido como ' + updated.displayName + '.');
        setReload((value) => value + 1);
      }} />}
    {importing && <ImportBankDialog onSessionEnd={onSessionEnd} onClose={() => setImporting(false)}
      onImported={(bank) => {
        setImporting(false);
        setNotice('Conexão de ' + bank.displayName + ' vinculada.');
        setReload((value) => value + 1);
      }} />}
  </main>;
}

function AssignBankDialog({ bank, onClose, onSaved, onSessionEnd }: {
  bank: BankConnection; onClose: () => void; onSaved: (bank: BankConnection) => void; onSessionEnd: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selectedKey, setSelectedKey] = useState(bank.bankKey ?? '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    try {
      const updated = await request<BankConnection>('/banks/' + encodeURIComponent(bank.itemId), {
        method: 'PATCH',
        body: { bankKey: selectedKey || null },
      });
      onSaved(updated);
    } catch (failure) {
      if (isUnauthorized(failure)) onSessionEnd();
      else setError(messageFor(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog ref={dialog} className="transaction-dialog" aria-labelledby="assign-bank-title" onCancel={(event) => {
      event.preventDefault();
      if (!pending) onClose();
    }}>
      <header className="dialog-header"><h2 id="assign-bank-title">Identificar banco</h2></header>
      <form className="form-stack" onSubmit={submit}>
        <div className="bank-picker-preview">
          <BankLogo bankKey={selectedKey || null} institution={bank.institution} size="lg" />
          <div>
            <strong>{BANK_CATALOG.find((entry) => entry.key === selectedKey)?.name ?? bank.institution}</strong>
            <p className="muted">Conexão via {bank.institution}</p>
          </div>
        </div>
        <label className="field">
          Banco do catálogo
          <select value={selectedKey} onChange={(event) => setSelectedKey(event.target.value)} disabled={pending}>
            <option value="">Usar nome da conexão ({bank.institution})</option>
            {BANK_CATALOG.map((entry) => (
              <option key={entry.key} value={entry.key}>{entry.name}</option>
            ))}
          </select>
        </label>
        {error && <p className="feedback error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onClose} disabled={pending}>Cancelar</button>
          <button type="submit" className="button primary" disabled={pending}>Salvar banco</button>
        </div>
      </form>
    </dialog>
  );
}

function ImportBankDialog({ onClose, onImported, onSessionEnd }: {
  onClose: () => void; onImported: (bank: BankConnection) => void; onSessionEnd: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState<BankConnection>();
  const [selectedKey, setSelectedKey] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const itemId = preview?.itemId ?? String(new FormData(event.currentTarget).get('itemId') ?? '').trim();
    setPending(true);
    setError('');
    try {
      const bank = await request<BankConnection>(
        preview ? '/banks/import' : '/banks/import/preview',
        { body: preview ? { itemId, ...(selectedKey && { bankKey: selectedKey }) } : { itemId } },
      );
      if (preview) onImported(bank);
      else {
        setPreview(bank);
        setSelectedKey(bank.bankKey ?? '');
      }
    } catch (failure) {
      if (isUnauthorized(failure)) onSessionEnd();
      else setError(messageFor(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog ref={dialog} className="transaction-dialog" aria-labelledby="import-bank-title" onCancel={(event) => {
      event.preventDefault();
      if (!pending) onClose();
    }}>
      <header className="dialog-header"><h2 id="import-bank-title">Importar conexão existente</h2></header>
      <form className="form-stack" onSubmit={submit}>
        {preview ? (
          <>
            <section className="bank-picker-preview" aria-label="Prévia da conexão">
              <BankLogo bankKey={selectedKey || preview.bankKey} institution={preview.displayName} size="lg" />
              <div>
                <strong>{BANK_CATALOG.find((entry) => entry.key === selectedKey)?.name ?? preview.displayName}</strong>
                <p className="muted">{connectionLabel(preview)}{preview.sandbox ? ' · Sandbox' : preview.legacy ? ' · Conexão direta' : ' · Open Finance'}</p>
              </div>
            </section>
            <label className="field">
              Banco de origem (opcional)
              <select value={selectedKey} onChange={(event) => setSelectedKey(event.target.value)} disabled={pending}>
                <option value="">Usar nome da conexão ({preview.institution})</option>
                {BANK_CATALOG.map((entry) => (
                  <option key={entry.key} value={entry.key}>{entry.name}</option>
                ))}
              </select>
            </label>
          </>
        ) : (
          <label className="field">
            Item ID
            <input name="itemId" type="text" required autoComplete="off" spellCheck={false} maxLength={80} disabled={pending} />
            <span className="muted">Copie o ID em Applications → Demo → Connected Items no painel da Pluggy.</span>
          </label>
        )}
        {error && <p className="feedback error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onClose} disabled={pending}>Cancelar</button>
          <button type="submit" className="button primary" disabled={pending}>
            {preview ? 'Confirmar importação' : 'Conferir conexão'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
