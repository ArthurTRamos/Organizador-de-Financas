/**
 * Propósito: Aplica migrations e lê ou grava dados no SQLite.
 * Fluxo: No adaptador de persistência, converte operações da aplicação em consultas SQL.
 */

import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { DateRange, MovementType, Transaction, TransactionCategory, User } from '../shared/contracts.js';
import type { Persistence } from './application.js';

interface TransactionRow {
  id: string;
  movement_type: MovementType;
  amount_cents: number;
  occurred_on: string;
  description: string | null;
  category_id: string;
  category_name: string;
}

/**
 * Converte uma linha do SQLite no contrato compartilhado de lançamento.
 * @param row Linha da consulta com a categoria associada.
 * @returns Lançamento com tipo e categoria no formato usado pela aplicação e pela API.
 */
function toTransaction(row: TransactionRow): Transaction {
  return {
    id: row.id,
    movementType: row.movement_type,
    amountCents: row.amount_cents,
    occurredOn: row.occurred_on,
    description: row.description,
    category: { id: row.category_id, name: row.category_name },
  };
}

const migrations = [
  { version: 1, file: new URL('./migrations/001-initial.sql', import.meta.url) },
  { version: 2, file: new URL('./migrations/002-income-categories.sql', import.meta.url) },
];

/**
 * Executa uma operação síncrona dentro de uma transação de escrita.
 * @param db Conexão SQLite sem uma transação ativa.
 * @param action Operação cujas gravações são revertidas em caso de erro.
 * @returns Resultado da operação após a confirmação da transação.
 */
function inTransaction<T>(db: DatabaseSync, action: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * Aplica as migrations pendentes e registra suas versões na mesma transação.
 * @param db Conexão SQLite aberta.
 */
function migrate(db: DatabaseSync) {
  inTransaction(db, () => {
    db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY) STRICT');
    const hasRun = db.prepare('SELECT version FROM schema_migrations WHERE version = ?');
    const record = db.prepare('INSERT INTO schema_migrations (version) VALUES (?)');
    for (const { version, file } of migrations) {
      if (hasRun.get(version)) continue;
      db.exec(readFileSync(file, 'utf8'));
      record.run(version);
    }
  });
}

/**
 * Abre o SQLite, habilita as restrições e prepara a persistência da aplicação.
 * @param path Caminho do arquivo do banco ou :memory: para uma base temporária.
 * @returns Adaptador de persistência com método para fechar a conexão.
 */
export function openSqlite(path: string): Persistence & { close(): void } {
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
    migrate(db);
  } catch (error) {
    db.close();
    throw error;
  }

  const insertUser = db.prepare(
    'INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?) ON CONFLICT (email) DO NOTHING',
  );
  const insertAccount = db.prepare(
    "INSERT INTO accounts (id, user_id, name, is_default) VALUES (?, ?, 'Conta principal', 1)",
  );
  const selectCredentials = db.prepare('SELECT id, name, email, password_hash FROM users WHERE email = ?');
  const insertSession = db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)');
  const deleteExpiredSessions = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
  const selectSessionUser = db.prepare(`
    SELECT u.id, u.name, u.email FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.id = ? AND s.user_id = ? AND s.expires_at > ?
  `);
  const deleteSession = db.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?');
  const selectCategories = db.prepare('SELECT id, name, kind FROM categories');
  const selectCategory = db.prepare('SELECT id, name, kind FROM categories WHERE id = ?');
  const selectAccount = db.prepare('SELECT id FROM accounts WHERE user_id = ? AND is_default = 1');
  const insertTransaction = db.prepare(`
    INSERT INTO transactions (
      id, user_id, account_id, category_id, movement_type, amount_cents, occurred_on, description, request_id
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, request_id) DO NOTHING
  `);
  const transactionProjection = `
    SELECT t.id, t.movement_type, t.amount_cents, t.occurred_on, t.description, t.category_id, c.name AS category_name
    FROM transactions t JOIN categories c ON c.id = t.category_id
    WHERE t.user_id = ?
  `;
  const selectTransactionByRequest = db.prepare(`
    ${transactionProjection} AND t.request_id = ?
  `);
  const selectTransactions = db.prepare(`
    ${transactionProjection} AND t.occurred_on BETWEEN ? AND ?
    ORDER BY t.occurred_on DESC, t.id DESC
  `);

  return {
    close: () => db.close(),
    createUserWithDefaultAccount(user, passwordHash, accountId) {
      return inTransaction(db, () => {
        const result = insertUser.run(user.id, user.name, user.email, passwordHash);
        if (!result.changes) return false;
        insertAccount.run(accountId, user.id);
        return true;
      });
    },
    findCredentials(email) {
      const row = selectCredentials.get(email) as (User & { password_hash: string }) | undefined;
      if (!row) return undefined;
      const { password_hash, ...user } = row;
      return { user, passwordHash: password_hash };
    },
    createSession(id, userId, expiresAt, now) {
      inTransaction(db, () => {
        deleteExpiredSessions.run(now);
        insertSession.run(id, userId, expiresAt);
      });
    },
    findSessionUser: (id, userId, now) => selectSessionUser.get(id, userId, now) as User | undefined,
    revokeSession(id, userId) {
      deleteSession.run(id, userId);
    },
    listCategories: () => {
      const categories = selectCategories.all() as unknown as TransactionCategory[];
      return categories.sort((a, b) => {
        const byOthers = Number(a.name === 'Outros') - Number(b.name === 'Outros');
        if (byOthers) return byOthers;
        return a.name.localeCompare(b.name, 'pt-BR');
      });
    },
    findCategory: (id) => selectCategory.get(id) as TransactionCategory | undefined,
    findDefaultAccountId: (userId) => (selectAccount.get(userId) as { id: string } | undefined)?.id,
    saveTransaction(userId, accountId, transaction, requestId) {
      const insertion = insertTransaction.run(transaction.id, userId, accountId, transaction.category.id,
        transaction.movementType, transaction.amountCents, transaction.occurredOn, transaction.description, requestId);
      if (insertion.changes) return transaction;
      // Em conflito de chave, o caso de uso compara os dados com o lançamento original.
      const existing = selectTransactionByRequest.get(userId, requestId) as unknown as TransactionRow | undefined;
      if (!existing) throw new Error('Lançamento repetido sem registro correspondente.');
      return toTransaction(existing);
    },
    listTransactions(userId, { startDate, endDate }: DateRange) {
      const rows = selectTransactions.all(userId, startDate, endDate) as unknown as TransactionRow[];
      return rows.map(toTransaction);
    },
  };
}
