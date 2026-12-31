/**
 * Propósito: Renderiza o logo vetorial local de cada banco do catálogo brasileiro.
 * Fluxo: Reutilizado nas telas de Bancos, Visão geral e Investimentos sem depender de imagens externas.
 */

import { findBankByKey, resolveBankDisplay } from '../../shared/banks.js';

function BankMark({ bankKey, shortName, textColor, secondaryColor }: {
  bankKey: string;
  shortName: string;
  textColor: string;
  secondaryColor?: string;
}) {
  switch (bankKey) {
    case 'banco-do-brasil':
      return (
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <path d="M20 7 L31 15 L20 23 L9 15 Z" fill="none" stroke={secondaryColor ?? '#003DA5'} strokeWidth="3.2" strokeLinejoin="round" />
          <path d="M20 17 L31 25 L20 33 L9 25 Z" fill="none" stroke={secondaryColor ?? '#003DA5'} strokeWidth="3.2" strokeLinejoin="round" />
        </svg>
      );
    case 'santander':
      return (
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <path
            d="M20 9c-1.5 3.6 3.5 5.4 2.1 9.5-.7 2-3.4 2.9-3.9 5-.4 1.9 1.6 3.5 3.9 4.5-4.8-.1-9.6-2.4-9.6-6.2 0-2.6 2.1-4.3 4.2-5.7-.9 1.9 0 3.7 1.4 4.4-1.5-2.8 1.9-5.8 1.9-11.5Zm0 18.7c3.9-.2 7.5-2 7.5-5.3 0-2.4-2-4.2-4.2-5.3.7 1.8-.3 3.7-1.6 4.7 1.6 1.5 1.8 3.8-1.7 5.9Z"
            fill={textColor}
          />
        </svg>
      );
    case 'caixa':
      return (
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <path d="M12 12 L20 20 L12 28" fill="none" stroke="#FFFFFF" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M28 12 L20 20 L28 28" fill="none" stroke={secondaryColor ?? '#F37021'} strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'bradesco':
      return (
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <path d="M11 25 C14 14, 26 14, 29 25" fill="none" stroke={textColor} strokeWidth="3.6" strokeLinecap="round" />
          <path d="M15 26 C17 19, 23 19, 25 26" fill="none" stroke={textColor} strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="20" cy="29.5" r="2.2" fill={textColor} />
        </svg>
      );
    case 'itau':
      return (
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <rect x="4" y="4" width="32" height="32" rx="7" fill={secondaryColor ?? '#003399'} />
          <text x="20" y="25" textAnchor="middle" fill="#FFD100" fontSize="12.5" fontWeight="800" fontFamily="DM Sans, sans-serif" letterSpacing="-0.03em">
            itaú
          </text>
        </svg>
      );
    case 'xp':
      return (
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <rect x="4" y="4" width="32" height="32" rx="7" fill="none" stroke={secondaryColor ?? '#FFC700'} strokeWidth="2" />
          <text x="20" y="25.5" textAnchor="middle" fill={textColor} fontSize="15" fontWeight="800" fontFamily="DM Sans, sans-serif">
            XP
          </text>
        </svg>
      );
    case 'nubank':
      return (
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <text x="20" y="26" textAnchor="middle" fill={textColor} fontSize="19" fontWeight="700" fontFamily="DM Sans, sans-serif" letterSpacing="-0.06em">
            nu
          </text>
        </svg>
      );
    case 'safra':
      return (
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <path d="M12 20 L20 10 L28 20 L20 30 Z" fill="none" stroke={secondaryColor ?? '#C5A059'} strokeWidth="2.8" />
          <text x="20" y="24" textAnchor="middle" fill={textColor} fontSize="11.5" fontWeight="700" fontFamily="Instrument Serif, Georgia, serif">
            S
          </text>
        </svg>
      );
    case 'sicoob':
      return (
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <path d="M20 10 L30 28 L10 28 Z" fill="none" stroke={secondaryColor ?? '#00AE9D'} strokeWidth="3.5" strokeLinejoin="round" />
          <path d="M20 16 L25 25 L15 25 Z" fill="#C9D200" />
        </svg>
      );
    case 'pagbank':
      return (
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="17" cy="20" r="8" fill={secondaryColor ?? '#FFD100'} opacity="0.92" />
          <circle cx="23" cy="20" r="8" fill="#FFFFFF" opacity="0.88" />
        </svg>
      );
    case 'c6':
      return (
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <text x="20" y="25.5" textAnchor="middle" fill={textColor} fontSize="16" fontWeight="700" fontFamily="DM Sans, sans-serif" letterSpacing="-0.04em">
            C6
          </text>
        </svg>
      );
    default: {
      const fontSize = shortName.length >= 3 ? 11.5 : shortName.length === 2 ? 14.5 : 18;
      return (
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <text x="20" y="25.5" textAnchor="middle" fill={textColor} fontSize={fontSize} fontWeight="700" fontFamily="DM Sans, sans-serif" letterSpacing="-0.03em">
            {shortName}
          </text>
        </svg>
      );
    }
  }
}

export function BankLogo({ bankKey, institution, size = 'md' }: {
  bankKey?: string | null;
  institution: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const entry = findBankByKey(bankKey) ?? resolveBankDisplay(institution, bankKey).entry;
  if (!entry) {
    return (
      <span className={`bank-logo bank-logo-${size} bank-logo-generic`} aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 10.5 12 4l9 6.5" />
          <path d="M5 10.5v7M9.5 10.5v7M14.5 10.5v7M19 10.5v7" />
          <path d="M3 20h18" />
        </svg>
      </span>
    );
  }
  return (
    <span
      className={`bank-logo bank-logo-${size}`}
      style={{ backgroundColor: entry.color }}
      aria-hidden="true"
    >
      <BankMark
        bankKey={entry.key}
        shortName={entry.shortName}
        textColor={entry.textColor}
        secondaryColor={entry.secondaryColor}
      />
    </span>
  );
}
