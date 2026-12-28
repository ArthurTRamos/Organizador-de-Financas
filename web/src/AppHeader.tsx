import { useState } from 'react';
import { Link, NavLink } from 'react-router';
import type { User } from '../../shared/contracts.js';
import { Brand } from './AuthScreen.js';
import { isUnauthorized, messageFor, request } from './api.js';

export function AppHeader({ user, onSessionEnd }: { user: User; onSessionEnd: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState('');
  const initials = user.name.split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join('').toLocaleUpperCase('pt-BR');

  async function logout() {
    setLeaving(true);
    setError('');
    try {
      await request<void>('/auth/logout', { method: 'POST' });
      onSessionEnd();
    } catch (failure) {
      if (isUnauthorized(failure)) onSessionEnd();
      else setError(messageFor(failure));
    } finally {
      setLeaving(false);
    }
  }

  return (
    <header className="app-header">
      <nav className="app-nav" aria-label="Navegação principal">
        <Link to="/visao-geral" className="brand-link" aria-label="Clara, visão geral"><Brand /></Link>
        <div className="nav-links">
          <NavLink to="/visao-geral" className="nav-link">Visão geral</NavLink>
          <NavLink to="/investimentos" className="nav-link">Investimentos</NavLink>
        </div>
        <div className="nav-profile">
          <span className="avatar" title={user.name} aria-label={user.name}>{initials}</span>
          <button type="button" className="text-button" onClick={logout} disabled={leaving}>
            {leaving ? 'Saindo…' : 'Sair'}
          </button>
        </div>
      </nav>
      {error && <p className="feedback error" role="alert">{error}</p>}
    </header>
  );
}
