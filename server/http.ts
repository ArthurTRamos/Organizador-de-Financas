/**
 * Propósito: Expõe as rotas da Clara e traduz erros em respostas HTTP.
 * Fluxo: No adaptador HTTP, valida requisições do frontend e invoca os casos de uso.
 */

import express from 'express';
import type { CookieOptions, ErrorRequestHandler, Request, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { BANK_CATALOG_KEYS } from '../shared/banks.js';
import { INVESTMENT_MOVEMENT_TYPES, MAX_AMOUNT_CENTS, MAX_DESCRIPTION, MIN_PASSWORD, MOVEMENT_TYPES, PERIODS } from '../shared/contracts.js';
import { ApplicationError, SESSION_SECONDS } from './application.js';
import type { Application, FailureCode } from './application.js';
import { periodBounds } from '../shared/periods.js';
import { OpenFinanceError, type OpenFinance } from './open-finance.js';
import { PluggyCheckError } from './pluggy.js';
import type { BankConnections } from './bank-connections.js';

const email = z.string().trim().max(254).pipe(z.email());
const registerBody = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email,
  password: z.string().min(MIN_PASSWORD).max(128),
});
const loginBody = z.strictObject({
  email,
  password: z.string().min(1).max(128),
});
// A conversão de volta para ISO identifica datas que o JavaScript ajusta para outro dia.
const date = z.string().regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
});
const categoryId = z.string().min(1).max(64);
const bankItemId = z.uuid();
const bankKeySchema = z.enum(BANK_CATALOG_KEYS).nullable();
const movementType = z.enum(MOVEMENT_TYPES);
const transactionBody = z.strictObject({
  movementType: movementType.optional(),
  amountCents: z.number().int().min(1).max(MAX_AMOUNT_CENTS),
  occurredOn: date,
  categoryId,
  description: z.string().trim().max(MAX_DESCRIPTION).optional(),
  bankItemId: bankItemId.nullable().optional(),
});
const month = z.string().regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/).optional();
const dashboardQuery = z.strictObject({
  period: z.enum(PERIODS), date, categoryId: categoryId.optional(), bankItemId: bankItemId.optional(),
});
const categoryKind = z.enum([...MOVEMENT_TYPES, 'all']).optional();
const categoryBody = z.strictObject({
  name: z.string().trim().min(1).max(60),
  kind: movementType,
});
const requestId = z.string().regex(/^[a-f0-9]{32}$/).optional();
const pathId = z.string();
const investmentPeriod = dashboardQuery.omit({ categoryId: true });
const importBody = z.strictObject({
  itemId: z.string().trim().toLowerCase().pipe(z.uuid()),
  bankKey: bankKeySchema.optional(),
});
const bankKeyBody = z.strictObject({ bankKey: bankKeySchema });
const cardConfirmation = z.strictObject({
  connectionId: z.uuid().optional(),
  choice: z.union([z.strictObject({ categoryId }), z.strictObject({ transactionId: z.string().min(1).max(100) })]),
  expected: z.strictObject({ amountCents: z.number().int().positive().max(MAX_AMOUNT_CENTS), postedOn: date }),
});
const valuationBody = z.strictObject({
  valuedOn: date,
  amountCents: z.number().int().min(0).max(MAX_AMOUNT_CENTS),
});
const investmentBody = z.strictObject({
  name: z.string().trim().min(1).max(100),
  institution: z.string().trim().min(1).max(100),
  kind: z.string().trim().min(1).max(100),
  bankItemId: bankItemId.nullable().optional(),
  initialValuation: valuationBody.optional(),
});
const investmentMovementBody = z.strictObject({
  kind: z.enum(INVESTMENT_MOVEMENT_TYPES),
  amountCents: z.number().int().min(1).max(MAX_AMOUNT_CENTS),
  occurredOn: date,
  description: z.string().trim().max(MAX_DESCRIPTION).nullable().optional(),
});

const responses: Record<FailureCode, [number, string]> = {
  email_in_use: [409, 'Já existe uma conta com esse e-mail.'],
  invalid_credentials: [401, 'E-mail ou senha inválidos.'],
  unauthorized: [401, 'Entre na sua conta para continuar.'],
  invalid_category: [422, 'Selecione uma categoria válida para a operação.'],
  category_exists: [409, 'Já existe uma categoria com esse nome.'],
  category_not_found: [404, 'Categoria não encontrada.'],
  invalid_bank: [422, 'Selecione um banco conectado válido.'],
  request_conflict: [409, 'Esta solicitação já foi usada com outros dados.'],
  investment_not_found: [404, 'Registro de investimento não encontrado.'],
  valuation_date_conflict: [409, 'Já existe uma posição nesta data. Edite a posição registrada.'],
  future_investment_date: [422, 'Informe uma data até hoje.'],
  default_account_missing: [500, 'Não foi possível localizar a conta principal.'],
};
const invalidInput = 'Confira os dados informados.';

/**
 * Localiza o cookie de sessão entre os cookies recebidos.
 * @param request Requisição Express.
 * @param name Nome exato do cookie configurado pelo servidor.
 * @returns Valor do cookie ou string vazia se ele estiver ausente.
 */
function sessionCookie(request: Request, name: string) {
  const prefix = `${name}=`;
  const cookies = request.headers.cookie?.split(';') ?? [];
  return cookies.map((part) => part.trim()).find((part) => part.startsWith(prefix))?.slice(prefix.length) ?? '';
}

/**
 * Configura as rotas da API e, quando disponível, serve a interface compilada.
 * @param application Casos de uso acionados pelas rotas.
 * @param options Origem permitida pelo servidor e diretório opcional do frontend compilado.
 * @returns Aplicação Express configurada para receber requisições.
 */
export function createHttpApp(
  application: Application,
  { appOrigin, webDirectory, openFinance, banks }: {
    appOrigin: string; webDirectory?: string; openFinance?: OpenFinance; banks?: BankConnections;
  },
) {
  const app = express();
  const api = express.Router();
  const secure = new URL(appOrigin).protocol === 'https:';
  const cookieName = secure ? '__Host-clara_session' : 'clara_session';
  const cookie: CookieOptions = { httpOnly: true, secure, sameSite: 'lax', path: '/' };
  const readToken = (req: Request) => sessionCookie(req, cookieName);
  app.disable('x-powered-by');

  if (banks) {
    api.post('/open-finance/webhook', express.raw({ type: 'application/json', limit: '32kb' }), async (req, res) => {
      if (!Buffer.isBuffer(req.body)) {
        res.status(400).end();
        return;
      }
      await banks.webhook(req.body, req.get('X-Pluggy-Signature') ?? '');
      res.status(204).end();
    });
  }

  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.get('Origin') === appOrigin) {
      next();
      return;
    }
    res.status(403).json({ code: 'invalid_origin', message: 'Origem da solicitação inválida.' });
  });
  api.use(express.json({ limit: '8kb' }));

  const requireAuth: RequestHandler = async (req, res, next) => {
    const { user } = await application.authenticate(readToken(req));
    res.locals.user = user;
    next();
  };

  api.post('/auth/register', async (req, res) => {
    const user = await application.register(registerBody.parse(req.body));
    res.status(201).json(user);
  });

  api.post('/auth/login', rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 15,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { code: 'too_many_attempts', message: 'Muitas tentativas. Aguarde 15 minutos e tente novamente.' },
  }), async (req, res) => {
    const { user, token } = await application.login(loginBody.parse(req.body));
    res.cookie(cookieName, token, { ...cookie, maxAge: SESSION_SECONDS * 1000 }).json(user);
  });

  api.get('/auth/me', requireAuth, (_req, res) => res.json(res.locals.user));

  api.post('/auth/logout', async (req, res) => {
    await application.logout(readToken(req));
    res.clearCookie(cookieName, cookie).status(204).end();
  });

  api.get('/categories', requireAuth, async (req, res) => {
    const kind = categoryKind.parse(req.query.movementType);
    const categories = await application.listCategories(res.locals.user.id, kind === 'all' ? undefined : kind ?? 'expense');
    res.json(kind ? categories : categories.map(({ id, name }) => ({ id, name })));
  });

  api.post('/categories', requireAuth, async (req, res) => {
    const category = await application.createCategory(res.locals.user.id, categoryBody.parse(req.body));
    res.status(201).json(category);
  });

  api.delete('/categories/:id', requireAuth, async (req, res) => {
    await application.deleteCategory(res.locals.user.id, pathId.parse(req.params.id));
    res.status(204).end();
  });

  api.post('/transactions', requireAuth, async (req, res) => {
    const input = transactionBody.parse(req.body);
    const transaction = await application.createTransaction(
      res.locals.user.id, { ...input, movementType: input.movementType ?? 'expense' },
      requestId.parse(req.get('Idempotency-Key')) ?? null,
    );
    res.status(201).json(transaction);
  });

  api.get('/dashboard', requireAuth, async (req, res) => {
    const query = req.query;
    if (query.period === undefined && query.date === undefined && query.categoryId === undefined && query.bankItemId === undefined) {
      res.json(await application.dashboard(res.locals.user.id, month.parse(query.month)));
      return;
    }
    const filters = dashboardQuery.parse(query);
    res.json(await application.periodSummary(
      res.locals.user.id, filters.period, filters.date, filters.categoryId, filters.bankItemId,
    ));
  });

  api.get('/investments', requireAuth, async (req, res) => {
    const { period, date, bankItemId: selectedBank } = investmentPeriod.parse(req.query);
    res.json(await application.investmentPortfolio(res.locals.user.id, period, date, selectedBank));
  });

  api.post('/investments', requireAuth, async (req, res) => {
    res.status(201).json(await application.createInvestment(res.locals.user.id, investmentBody.parse(req.body)));
  });

  api.get('/investments/:investmentId', requireAuth, async (req, res) => {
    res.json(await application.investmentDetails(res.locals.user.id, pathId.parse(req.params.investmentId)));
  });

  api.post('/investments/:investmentId/movements', requireAuth, async (req, res) => {
    const key = requestId.unwrap().parse(req.get('Idempotency-Key'));
    const movement = await application.createInvestmentMovement(
      res.locals.user.id, pathId.parse(req.params.investmentId), investmentMovementBody.parse(req.body), key,
    );
    res.status(201).json(movement);
  });

  api.patch('/investments/:investmentId/movements/:id', requireAuth, async (req, res) => {
    const movement = await application.updateInvestmentMovement(
      res.locals.user.id, pathId.parse(req.params.investmentId), pathId.parse(req.params.id), investmentMovementBody.parse(req.body),
    );
    res.json(movement);
  });

  api.delete('/investments/:investmentId/movements/:id', requireAuth, async (req, res) => {
    await application.deleteInvestmentMovement(res.locals.user.id, pathId.parse(req.params.investmentId), pathId.parse(req.params.id));
    res.status(204).end();
  });

  api.post('/investments/:investmentId/valuations', requireAuth, async (req, res) => {
    const valuation = await application.createInvestmentValuation(
      res.locals.user.id, pathId.parse(req.params.investmentId), valuationBody.parse(req.body),
    );
    res.status(201).json(valuation);
  });

  api.patch('/investments/:investmentId/valuations/:id', requireAuth, async (req, res) => {
    const valuation = await application.updateInvestmentValuation(
      res.locals.user.id, pathId.parse(req.params.investmentId), pathId.parse(req.params.id), valuationBody.parse(req.body),
    );
    res.json(valuation);
  });

  api.delete('/investments/:investmentId/valuations/:id', requireAuth, async (req, res) => {
    await application.deleteInvestmentValuation(res.locals.user.id, pathId.parse(req.params.investmentId), pathId.parse(req.params.id));
    res.status(204).end();
  });

  if (openFinance) {
    api.get('/open-finance/positions', requireAuth, async (_req, res) => {
      res.json(await openFinance.positions(res.locals.user.id));
    });
    api.post('/open-finance/positions/refresh', requireAuth, async (_req, res) => {
      res.json(await openFinance.positions(res.locals.user.id, true));
    });
    api.get('/open-finance/card-movements', requireAuth, async (req, res) => {
      const { period, date } = investmentPeriod.parse(req.query);
      res.json(await openFinance.cardMovements(res.locals.user.id, periodBounds(period, date)));
    });
    api.post('/open-finance/card-movements/refresh', requireAuth, async (req, res) => {
      const { period, date } = investmentPeriod.parse(req.body);
      res.json(await openFinance.cardMovements(res.locals.user.id, periodBounds(period, date), true));
    });
    api.get('/open-finance/card-movements/:id/review', requireAuth, async (req, res) => {
      res.json(await openFinance.review(res.locals.user.id, z.uuid().parse(req.params.id), z.uuid().optional().parse(req.query.connectionId)));
    });
    api.post('/open-finance/card-movements/:id/confirm', requireAuth, async (req, res) => {
      const { choice, expected, connectionId } = cardConfirmation.parse(req.body);
      res.json(await openFinance.confirm(res.locals.user.id, z.uuid().parse(req.params.id), choice, expected, connectionId));
    });
  }

  if (banks) {
    api.get('/banks/access', requireAuth, (_req, res) => {
      banks.authorize(res.locals.user.id);
      res.status(204).end();
    });
    api.get('/banks', requireAuth, async (_req, res) => {
      res.json(await banks.list(res.locals.user.id));
    });
    api.post('/banks/import/preview', requireAuth, async (req, res) => {
      const { itemId } = importBody.parse(req.body);
      res.json(await banks.previewImport(res.locals.user.id, itemId));
    });
    api.post('/banks/import', requireAuth, async (req, res) => {
      const { itemId, bankKey } = importBody.parse(req.body);
      res.json(await banks.importConnection(res.locals.user.id, itemId, bankKey));
    });
    api.patch('/banks/:itemId', requireAuth, async (req, res) => {
      const { bankKey } = bankKeyBody.parse(req.body);
      res.json(await banks.setBankKey(res.locals.user.id, z.uuid().parse(req.params.itemId), bankKey));
    });
    api.post('/banks/connect', requireAuth, async (req, res) => {
      const { itemId } = z.strictObject({ itemId: z.uuid().optional() }).parse(req.body);
      res.json(await banks.start(res.locals.user.id, itemId));
    });
    api.get('/banks/connect/:id', requireAuth, async (req, res) => {
      res.json(await banks.resume(res.locals.user.id, z.uuid().parse(req.params.id)));
    });
    api.post('/banks/connect/:id', requireAuth, async (req, res) => {
      const { itemId } = z.strictObject({ itemId: z.uuid() }).parse(req.body);
      res.json(await banks.confirm(res.locals.user.id, z.uuid().parse(req.params.id), itemId));
    });
    api.delete('/banks/:itemId', requireAuth, async (req, res) => {
      await banks.disconnect(res.locals.user.id, z.uuid().parse(req.params.itemId));
      res.status(204).end();
    });
  }

  api.use((_req, res) => res.status(404).json({ code: 'not_found', message: 'Rota não encontrada.' }));

  const apiError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof OpenFinanceError) {
      res.status(error.status).json({ code: error.code, message: error.message });
      return;
    }
    if (error instanceof PluggyCheckError) {
      res.status(502).json({ code: 'pluggy_unavailable', message: 'Não foi possível atualizar os dados conectados.' });
      return;
    }
    if (error instanceof ApplicationError) {
      const [status, message] = responses[error.code];
      res.status(status).json({ code: error.code, message });
      return;
    }
    if (error instanceof z.ZodError || error.type === 'entity.parse.failed') {
      res.status(400).json({ code: 'invalid_input', message: invalidInput });
      return;
    }
    if (error.type === 'entity.too.large') {
      res.status(413).json({ code: 'body_too_large', message: 'A solicitação é grande demais.' });
      return;
    }
    console.error('Falha na API', error);
    res.status(500).json({ code: 'internal_error', message: 'Ocorreu um erro. Tente novamente.' });
  };
  api.use(apiError);
  app.use('/api', api);

  if (webDirectory) {
    app.use(express.static(webDirectory));
    app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: webDirectory }));
  }
  return app;
}
