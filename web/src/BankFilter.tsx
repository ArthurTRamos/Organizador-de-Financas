/**
 * Propósito: Carrega as conexões bancárias e oferece o filtro por banco de origem.
 * Fluxo: Compartilhado entre Visão geral e Investimentos para filtrar dados conectados e manuais.
 */

import { useEffect, useState } from 'react';
import type { BankConnection } from '../../shared/open-finance.js';
import { ApiError, isUnauthorized, request } from './api.js';
import { BankLogo } from './BankLogo.js';

export function useBankConnections(onSessionEnd: () => void) {
  const [banks, setBanks] = useState<BankConnection[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    request<{ connections: BankConnection[] }>('/banks', { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) {
          setBanks(data.connections.filter((bank) => bank.lifecycle === 'active'));
          setLoaded(true);
        }
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        if (isUnauthorized(failure)) {
          onSessionEnd();
          return;
        }
        if (failure instanceof ApiError && failure.status === 404) {
          setBanks([]);
          setLoaded(true);
        }
      });
    return () => controller.abort();
  }, [onSessionEnd]);

  return { banks, loaded };
}

export function BankOriginFilter({ banks, selectedId, onChange }: {
  banks: BankConnection[];
  selectedId: string;
  onChange: (bankItemId: string) => void;
}) {
  if (!banks.length) return null;
  return (
    <div className="bank-filter" role="group" aria-label="Filtrar por banco de origem">
      <span className="bank-filter-label muted">Banco de origem</span>
      <div className="bank-filter-chips">
        <button
          type="button"
          className="bank-chip"
          aria-pressed={selectedId === ''}
          onClick={() => onChange('')}
        >
          Todos os bancos
        </button>
        {banks.map((bank) => (
          <button
            key={bank.itemId}
            type="button"
            className="bank-chip"
            aria-pressed={selectedId === bank.itemId}
            onClick={() => onChange(selectedId === bank.itemId ? '' : bank.itemId)}
          >
            <BankLogo bankKey={bank.bankKey} institution={bank.displayName} size="sm" />
            <span>{bank.displayName}{bank.sandbox ? ' (Sandbox)' : ''}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
