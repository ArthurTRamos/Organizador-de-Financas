import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import type { User } from '../../shared/contracts.js';
import { MIN_PASSWORD } from '../../shared/contracts.js';
import { messageFor, request } from './api.js';

export function Brand() {
  return (
    <span className="brand">
      <span className="brand-symbol" aria-hidden="true">C</span>
      <span>clara</span>
    </span>
  );
}

export function AuthScreen({ mode, onLogin }: { mode: 'register' | 'login'; onLogin: (user: User) => void }) {
  const registering = mode === 'register';
  const navigate = useNavigate();
  const { state } = useLocation();
  const registered = !registering && state?.registered === true;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [confirmationError, setConfirmationError] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const email = String(values.get('email') ?? '');
    const password = String(values.get('password') ?? '');
    const name = String(values.get('name') ?? '').trim();

    setError('');
    setConfirmationError(false);
    if (registering && !name) {
      setError('Informe seu nome.');
      form.querySelector<HTMLInputElement>('[name=name]')?.focus();
      return;
    }
    if (registering && password !== values.get('confirmPassword')) {
      setConfirmationError(true);
      form.querySelector<HTMLInputElement>('[name=confirmPassword]')?.focus();
      return;
    }

    setPending(true);
    try {
      if (registering) {
        await request<User>('/auth/register', { body: { name, email, password } });
        navigate('/entrar', { replace: true, state: { registered: true, email } });
      } else {
        onLogin(await request<User>('/auth/login', { body: { email, password } }));
        navigate('/visao-geral', { replace: true });
      }
    } catch (error) {
      setError(messageFor(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="auth-layout">
      <section className="auth-main" aria-labelledby="auth-title">
        <Brand />
        <div className="auth-content">
          <h1 id="auth-title">{registering ? 'Crie sua conta' : 'Entre na sua conta'}</h1>
          <p className="muted">{registering ? 'Comece a organizar suas finanças.' : 'Acesse o resumo das suas finanças.'}</p>
          {registered && <p className="feedback success" role="status">Conta criada. Entre para continuar.</p>}
          <form className="form-stack" onSubmit={submit}>
            {registering && (
              <label className="field">Nome completo
                <input name="name" autoComplete="name" placeholder="Como quer ser chamado?" required maxLength={100} />
              </label>
            )}
            <label className="field">E-mail
              <input
                name="email" type="email" autoComplete="email" required maxLength={254}
                placeholder="voce@exemplo.com" defaultValue={registered ? state.email : ''}
              />
            </label>
            <label className="field">Senha
              <input
                name="password" type="password" autoComplete={registering ? 'new-password' : 'current-password'}
                required minLength={registering ? MIN_PASSWORD : undefined} maxLength={128}
                placeholder={registering ? 'Crie uma senha' : 'Digite sua senha'}
                aria-describedby={registering ? 'password-hint' : undefined}
              />
              {registering && <span id="password-hint" className="field-note">Use pelo menos {MIN_PASSWORD} caracteres.</span>}
            </label>
            {registering && (
              <label className="field">Confirme a senha
                <input
                  name="confirmPassword" type="password" autoComplete="new-password"
                  required maxLength={128} placeholder="Digite a senha novamente"
                  aria-invalid={confirmationError || undefined}
                  aria-describedby={confirmationError ? 'confirm-error' : undefined}
                  onChange={() => setConfirmationError(false)}
                />
                {confirmationError && <span id="confirm-error" className="field-error" role="alert">As senhas precisam ser iguais.</span>}
              </label>
            )}
            {error && <p className="feedback error" role="alert">{error}</p>}
            <button type="submit" className="button primary" disabled={pending}>
              {pending ? 'Aguarde…' : registering ? 'Criar conta' : 'Entrar'}
            </button>
          </form>
          <p className="auth-switch">
            {registering ? 'Já tem uma conta?' : 'Ainda não tem conta?'}{' '}
            <Link to={registering ? '/entrar' : '/cadastro'}>{registering ? 'Entrar' : 'Criar conta'}</Link>
          </p>
        </div>
      </section>
      <aside className="auth-preview" aria-labelledby="preview-title">
        <div>
          <h2 id="preview-title">Seu dinheiro em perspectiva</h2>
          <p>Acompanhe suas despesas em um só lugar.</p>
          <section className="preview-card" aria-label="Exemplo de resumo mensal">
            <span>Despesas do mês · exemplo</span>
            <strong>R$ 1.460,00</strong>
            <div className="preview-detail"><span>Alimentação</span><b>R$ 440,00</b></div>
          </section>
        </div>
      </aside>
    </main>
  );
}
