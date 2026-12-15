import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { env } from './lib/env';
import { authenticate } from './middleware/auth';
import { errorHandler, notFoundHandler } from './middleware/error';
import authRoutes from './modules/auth.routes';
import { customersRouter, staffRouter } from './modules/users.routes';
import { catalogRouter } from './modules/catalog.routes';
import subscriptionRoutes from './modules/subscriptions.routes';
import { invoicesRouter, paymentsRouter } from './modules/invoices.routes';
import reportRoutes from './modules/reports.routes';

export const app = express();

app.set('trust proxy', 1);
app.use(helmet());
app.use(
  cors({
    // Requests without an Origin header (health checks, curl) are allowed; browsers must match FRONTEND_URL.
    origin: (origin, cb) => cb(null, !origin || env.isAllowedOrigin(origin)),
    credentials: true,
    maxAge: 86_400,
  }),
);
app.use(compression());
app.use(express.json({ limit: '1mb' }));

app.get('/', (_req, res) => res.json({ name: 'Subvio API', status: 'ok', health: '/api/health' }));
app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

const limiter = (windowMinutes: number, limit: number, message: string, extra: Partial<Parameters<typeof rateLimit>[0]> = {}) =>
  rateLimit({ windowMs: windowMinutes * 60_000, limit, standardHeaders: 'draft-7', legacyHeaders: false, message: { message }, ...extra });

/** Limits per account (email) as well as per IP, so one account cannot be brute-forced or spammed with reset emails. */
const byEmail = (req: express.Request) => String(req.body?.email ?? '').trim().toLowerCase() || ipKeyGenerator(req.ip ?? '');

app.use('/api/auth', limiter(15, 100, 'Too many requests. Please wait a few minutes and try again.'));
app.use(
  '/api/auth/login',
  limiter(15, 10, 'Too many failed login attempts for this account. Try again in 15 minutes.', { keyGenerator: byEmail, skipSuccessfulRequests: true }),
);
app.use('/api/auth/forgot-password', limiter(60, 5, 'Too many reset requests for this email. Try again later.', { keyGenerator: byEmail }));
app.use('/api/auth', authRoutes);

const api = express.Router();
api.use(authenticate);
api.use('/customers', customersRouter);
api.use('/staff', staffRouter);
api.use('/', catalogRouter);
api.use('/subscriptions', subscriptionRoutes);
api.use('/invoices', invoicesRouter);
api.use('/payments', paymentsRouter);
api.use('/reports', reportRoutes);
app.use('/api', api);

app.use(notFoundHandler);
app.use(errorHandler);
