import 'dotenv/config';

const isProduction = process.env.NODE_ENV === 'production';

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

/** Frontend origins allowed by CORS. A "*" matches one subdomain label, e.g. https://subvio-*.vercel.app for Vercel previews. */
const origins = (process.env.FRONTEND_URL ?? (isProduction ? required('FRONTEND_URL') : 'http://localhost:5173'))
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const originPatterns = origins.map((o) => new RegExp(`^${o.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[a-z0-9-]+')}$`, 'i'));

const jwtSecret = required('JWT_SECRET');
if (isProduction && (jwtSecret.length < 32 || jwtSecret.includes('change-me'))) {
  throw new Error('JWT_SECRET must be a random string of at least 32 characters in production');
}

/** Parses `Name <email@x.com>` or a bare address. */
function parseSender(value: string) {
  const match = value.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return match ? { name: match[1].trim() || 'Subvio', email: match[2].trim() } : { name: 'Subvio', email: value.trim() };
}

export const env = {
  isProduction,
  databaseUrl: required('DATABASE_URL'),
  directUrl: process.env.DIRECT_URL?.trim() || required('DATABASE_URL'),
  dnsServers: (process.env.DNS_SERVERS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  port: Number(process.env.PORT ?? 5000),
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
  corsOrigins: origins,
  isAllowedOrigin: (origin: string) => originPatterns.some((p) => p.test(origin)),
  /** First FRONTEND_URL entry; used for links inside emails. */
  appUrl: origins.find((o) => !o.includes('*')) ?? origins[0],
  firebaseProjectId: process.env.FIREBASE_PROJECT_ID ?? '',
  email: {
    brevoApiKey: process.env.BREVO_API_KEY?.trim() ?? '',
    host: process.env.EMAIL_HOST ?? 'smtp.gmail.com',
    port: Number(process.env.EMAIL_PORT ?? 587),
    user: process.env.EMAIL_USER ?? '',
    password: process.env.EMAIL_PASSWORD ?? '',
    from: parseSender(process.env.EMAIL_FROM ?? process.env.EMAIL_USER ?? ''),
  },
};
