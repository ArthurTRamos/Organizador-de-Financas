/**
 * Propósito: Catálogo inicial dos principais bancos e instituições financeiras do Brasil.
 * Fluxo: Compartilhado entre frontend e backend para padronizar nomes, logos e identificação de conexões.
 */

export interface BankCatalogEntry {
  key: string;
  name: string;
  shortName: string;
  color: string;
  secondaryColor?: string;
  textColor: string;
  aliases: string[];
}

export const BANK_CATALOG: readonly BankCatalogEntry[] = [
  {
    key: 'nubank',
    name: 'Nubank',
    shortName: 'nu',
    color: '#820AD1',
    textColor: '#FFFFFF',
    aliases: ['nubank', 'nu', 'nu pagamentos', 'nu financeira', 'nuinvest'],
  },
  {
    key: 'itau',
    name: 'Itaú',
    shortName: 'itaú',
    color: '#EC7000',
    secondaryColor: '#003399',
    textColor: '#FFFFFF',
    aliases: ['itau', 'itau unibanco', 'banco itau', 'itaucard', 'iti', 'ion'],
  },
  {
    key: 'bradesco',
    name: 'Bradesco',
    shortName: 'B',
    color: '#CC092F',
    textColor: '#FFFFFF',
    aliases: ['bradesco', 'banco bradesco', 'bradescard', 'agora'],
  },
  {
    key: 'banco-do-brasil',
    name: 'Banco do Brasil',
    shortName: 'BB',
    color: '#F8D117',
    secondaryColor: '#003DA5',
    textColor: '#003DA5',
    aliases: ['banco do brasil', 'bb', 'ourocard'],
  },
  {
    key: 'caixa',
    name: 'Caixa Econômica Federal',
    shortName: 'CX',
    color: '#005CA9',
    secondaryColor: '#F37021',
    textColor: '#FFFFFF',
    aliases: ['caixa', 'caixa economica', 'caixa economica federal', 'cef'],
  },
  {
    key: 'santander',
    name: 'Santander',
    shortName: 'S',
    color: '#EC0000',
    textColor: '#FFFFFF',
    aliases: ['santander', 'banco santander', 'santander brasil'],
  },
  {
    key: 'inter',
    name: 'Inter',
    shortName: 'in',
    color: '#FF7A00',
    textColor: '#FFFFFF',
    aliases: ['inter', 'banco inter', 'intermedium'],
  },
  {
    key: 'c6',
    name: 'C6 Bank',
    shortName: 'C6',
    color: '#1A1A1A',
    textColor: '#FFFFFF',
    aliases: ['c6', 'c6 bank', 'banco c6'],
  },
  {
    key: 'btg',
    name: 'BTG Pactual',
    shortName: 'btg',
    color: '#001E62',
    textColor: '#FFFFFF',
    aliases: ['btg', 'btg pactual', 'banco btg pactual', 'btg+', 'btg mais'],
  },
  {
    key: 'xp',
    name: 'XP Investimentos',
    shortName: 'XP',
    color: '#121212',
    secondaryColor: '#FFC700',
    textColor: '#FFC700',
    aliases: ['xp', 'xp investimentos', 'banco xp', 'xp inc'],
  },
  {
    key: 'sicredi',
    name: 'Sicredi',
    shortName: 'SC',
    color: '#3FA110',
    textColor: '#FFFFFF',
    aliases: ['sicredi', 'banco sicredi'],
  },
  {
    key: 'sicoob',
    name: 'Sicoob',
    shortName: 'SB',
    color: '#003641',
    secondaryColor: '#00AE9D',
    textColor: '#FFFFFF',
    aliases: ['sicoob', 'banco sicoob', 'bancoob'],
  },
  {
    key: 'mercado-pago',
    name: 'Mercado Pago',
    shortName: 'MP',
    color: '#009EE3',
    textColor: '#FFFFFF',
    aliases: ['mercado pago', 'mercadopago'],
  },
  {
    key: 'picpay',
    name: 'PicPay',
    shortName: 'PP',
    color: '#21C25E',
    textColor: '#FFFFFF',
    aliases: ['picpay', 'pic pay'],
  },
  {
    key: 'pagbank',
    name: 'PagBank',
    shortName: 'PB',
    color: '#00A868',
    secondaryColor: '#FFD100',
    textColor: '#FFFFFF',
    aliases: ['pagbank', 'pagseguro', 'pag bank'],
  },
  {
    key: 'safra',
    name: 'Safra',
    shortName: 'SF',
    color: '#0A1F44',
    secondaryColor: '#C5A059',
    textColor: '#E5C67E',
    aliases: ['safra', 'banco safra', 'safrafinanceira'],
  },
  {
    key: 'banrisul',
    name: 'Banrisul',
    shortName: 'BR',
    color: '#004B8D',
    textColor: '#FFFFFF',
    aliases: ['banrisul', 'banco do estado do rio grande do sul'],
  },
  {
    key: 'neon',
    name: 'Neon',
    shortName: 'N',
    color: '#00A8E8',
    textColor: '#FFFFFF',
    aliases: ['neon', 'neon pagamentos'],
  },
  {
    key: 'original',
    name: 'Banco Original',
    shortName: 'OR',
    color: '#00A859',
    textColor: '#FFFFFF',
    aliases: ['original', 'banco original'],
  },
  {
    key: 'rico',
    name: 'Rico',
    shortName: 'R',
    color: '#FF5100',
    textColor: '#FFFFFF',
    aliases: ['rico', 'rico investimentos', 'rico corretora'],
  },
  {
    key: 'clear',
    name: 'Clear',
    shortName: 'CL',
    color: '#0066FF',
    textColor: '#FFFFFF',
    aliases: ['clear', 'clear corretora'],
  },
  {
    key: 'pan',
    name: 'Banco Pan',
    shortName: 'PAN',
    color: '#00B4F0',
    textColor: '#FFFFFF',
    aliases: ['pan', 'banco pan', 'bancopan'],
  },
  {
    key: 'bmg',
    name: 'Banco BMG',
    shortName: 'BMG',
    color: '#F37021',
    textColor: '#FFFFFF',
    aliases: ['bmg', 'banco bmg'],
  },
  {
    key: 'will',
    name: 'Will Bank',
    shortName: 'W',
    color: '#FFD500',
    textColor: '#121212',
    aliases: ['will', 'will bank', 'willbank'],
  },
] as const;

export const BANK_CATALOG_KEYS = BANK_CATALOG.map((bank) => bank.key) as [string, ...string[]];

const byKey = new Map(BANK_CATALOG.map((entry) => [entry.key, entry]));

function normalizeBankText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\bs\.?a\.?\b/g, ' ')
    .replace(/\bltda\.?\b/g, ' ')
    .replace(/[^a-z0-9+]+/g, ' ')
    .trim();
}

export function findBankByKey(key: string | null | undefined): BankCatalogEntry | undefined {
  if (!key) return undefined;
  return byKey.get(key);
}

export function matchBankByName(name: string | null | undefined): BankCatalogEntry | undefined {
  if (!name) return undefined;
  const normalized = normalizeBankText(name);
  if (!normalized || normalized === 'meupluggy' || normalized === 'pluggy') return undefined;
  const exact = BANK_CATALOG.find((bank) =>
    normalizeBankText(bank.name) === normalized || bank.aliases.some((alias) => normalizeBankText(alias) === normalized),
  );
  if (exact) return exact;
  const withoutBanco = normalized.replace(/^banco\s+/, '').trim();
  if (!withoutBanco) return undefined;
  return BANK_CATALOG.find((bank) =>
    normalizeBankText(bank.name) === withoutBanco || bank.aliases.some((alias) => normalizeBankText(alias) === withoutBanco),
  );
}

export function resolveBankDisplay(institution: string, bankKey?: string | null): {
  bankKey: string | null;
  displayName: string;
  entry?: BankCatalogEntry;
} {
  const explicit = findBankByKey(bankKey);
  if (explicit) return { bankKey: explicit.key, displayName: explicit.name, entry: explicit };
  const matched = matchBankByName(institution);
  if (matched) return { bankKey: matched.key, displayName: matched.name, entry: matched };
  return { bankKey: null, displayName: institution };
}
