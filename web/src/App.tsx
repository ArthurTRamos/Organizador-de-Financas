/**
 * Propósito: Restaura a sessão e controla o acesso às rotas React.
 * Fluxo: Na navegação, consulta a sessão da API e direciona o usuário às telas públicas ou ao painel.
 */

import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router';
import { dateInSaoPaulo, type Period, type User } from '../../shared/contracts.js';
import { AppHeader } from './AppHeader.js';
import { AuthScreen, Brand } from './AuthScreen.js';
import { BanksScreen } from './BanksScreen.js';
import { DashboardScreen } from './DashboardScreen.js';
import { InvestmentDetailsScreen, InvestmentsScreen } from './InvestmentsScreen.js';
import { isUnauthorized, messageFor, request } from './api.js';

/**
 * Restaura a sessão antes de resolver as rotas públicas e protegidas.
 * @returns Rotas da aplicação ou estado de carregamento e recuperação.
 */
export function App() {
  const [user, setUser] = useState<User | null>();
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  const [period, setPeriod] = useState<Period>('month');
  const [date, setDate] = useState(dateInSaoPaulo);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const controller = new AbortController();
    request<User>('/auth/me', { signal: controller.signal })
      .then(setUser)
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (isUnauthorized(error)) setUser(null);
        else setLoadError(messageFor(error));
      });
    return () => controller.abort();
  }, [retry]);

  const endSession = useCallback(() => {
    setUser(null);
    setPeriod('month');
    setDate(dateInSaoPaulo());
    navigate('/entrar', { replace: true });
  }, [navigate]);

  if (user === undefined) {
    return (
      <main className="initial-screen">
        <Brand />
        {loadError ? (
          <>
            <p role="alert">{loadError}</p>
            <button type="button" className="button primary" onClick={() => {
              setLoadError('');
              setRetry((value) => value + 1);
            }}>Tentar novamente</button>
          </>
        ) : <p role="status">Carregando…</p>}
      </main>
    );
  }

  const destination = user ? '/visao-geral' : '/entrar';
  const entryQuery = new URLSearchParams(location.search);
  const resume = entryQuery.get('conexao');
  const bankReturn = resume && /^[0-9a-f-]{36}$/i.test(resume) ? '?conexao=' + encodeURIComponent(resume) : '';
  const periodSelection = { period, date, onPeriodChange: setPeriod, onDateChange: setDate };
  return (
    <Routes>
      <Route path="/" element={<Navigate to={destination} replace />} />
      <Route path="/cadastro" element={user ? <Navigate to={destination} replace /> : (
        <AuthScreen key="register" mode="register" onLogin={setUser} />
      )} />
      <Route path="/entrar" element={user ? <Navigate to={entryQuery.get('retorno') === 'bancos' ? '/bancos' + bankReturn : destination} replace /> : (
        <AuthScreen key="login" mode="login" onLogin={setUser} />
      )} />
      <Route element={user ? (
        <><AppHeader user={user} onSessionEnd={endSession} /><Outlet /></>
      ) : <Navigate to={location.pathname === '/bancos' ? '/entrar?retorno=bancos' + (bankReturn && '&' + bankReturn.slice(1)) : '/entrar'} replace />}>
        <Route path="/visao-geral" element={<DashboardScreen {...periodSelection} onSessionEnd={endSession} />} />
        <Route path="/investimentos" element={<InvestmentsScreen {...periodSelection} onSessionEnd={endSession} />} />
        <Route path="/investimentos/:investmentId" element={<InvestmentDetailsScreen onSessionEnd={endSession} />} />
        <Route path="/bancos" element={<BanksScreen onSessionEnd={endSession} />} />
      </Route>
      <Route path="*" element={(
        <main className="initial-screen">
          <Brand />
          <h1>Página não encontrada</h1>
          <Link to={destination}>Voltar à Clara</Link>
        </main>
      )} />
    </Routes>
  );
}
