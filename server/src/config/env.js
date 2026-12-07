// Central environment loader.
// Everything the app needs to know about configuration lives here so that no
// module reads process.env directly (and so secrets never leak to the client).
import 'dotenv/config';
import crypto from 'node:crypto';

const bool = (v, fallback = false) =>
  v === undefined ? fallback : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());

const int = (v, fallback) => {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
};

const required = (name, value) => {
  if (!value) {
    throw new Error(
      `[config] Missing required environment variable ${name}. ` +
        'Copy server/.env.example to server/.env and fill it in.',
    );
  }
  return value;
};

const NODE_ENV = process.env.NODE_ENV || 'development';
const isProd = NODE_ENV === 'production';
const googleClientId = process.env.GOOGLE_CLIENT_ID || '';
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET || '';
const openaiApiKey = process.env.OPENAI_API_KEY || '';
const groqApiKey = process.env.GROQ_API_KEY || '';

export const env = {
  NODE_ENV,
  isProd,
  isTest: NODE_ENV === 'test',
  // PORT <= 0 means "any free port" which would make the API unreachable from
  // the documented client proxy, so it falls back to the default.
  PORT: (() => {
    const parsed = int(process.env.PORT, 4000);
    return parsed > 0 ? parsed : 4000;
  })(),
  CLIENT_ORIGIN: process.env.CLIENT_ORIGIN || 'http://localhost:5173',

  DATABASE_URL: required('DATABASE_URL', process.env.DATABASE_URL),

  SESSION_SECRET:
    process.env.SESSION_SECRET ||
    (isProd
      ? required('SESSION_SECRET', process.env.SESSION_SECRET)
      : crypto.createHash('sha256').update('dev-only-insecure-secret').digest('hex')),
  SESSION_TTL_MS: int(process.env.SESSION_TTL_MS, 30 * 24 * 60 * 60 * 1000),
  COOKIE_SECURE: bool(process.env.COOKIE_SECURE, isProd),

  GOOGLE_CLIENT_ID: googleClientId,
  GOOGLE_CLIENT_SECRET: googleClientSecret,
  GOOGLE_OAUTH_REDIRECT_URI:
    process.env.GOOGLE_OAUTH_REDIRECT_URI || 'http://localhost:4000/auth/google/callback',

  OPENAI_API_KEY: openaiApiKey,
  OPENAI_MODEL: process.env.OPENAI_MODEL || 'gpt-4o-mini',
  OPENAI_BASE_URL: process.env.OPENAI_BASE_URL || process.env.AI_BASE_URL || '',
  GROQ_API_KEY: groqApiKey,
  GROQ_MODEL: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
  AI_REQUEST_TIMEOUT_MS: int(process.env.AI_REQUEST_TIMEOUT_MS, 45000),

  TOKEN_ENCRYPTION_KEY: process.env.TOKEN_ENCRYPTION_KEY || '',
  PREMIUM_PRICE_LABEL: (process.env.PREMIUM_PRICE_LABEL || '').slice(0, 120),
  ENABLE_DEMO_LOGIN: bool(process.env.ENABLE_DEMO_LOGIN, !isProd),
  ENABLE_MOCK_PROVIDER: bool(process.env.ENABLE_MOCK_PROVIDER, true),
};

// Validate security-sensitive production configuration before accepting traffic.
if (isProd && (env.SESSION_SECRET.length < 32 || env.SESSION_SECRET === 'replace-with-a-long-random-string')) throw new Error('[config] SESSION_SECRET must be a strong secret of at least 32 characters.');
if (isProd && !env.COOKIE_SECURE) throw new Error('[config] COOKIE_SECURE must be enabled in production.');
if (googleClientId && googleClientSecret && !/^[0-9a-f]{64}$/i.test(env.TOKEN_ENCRYPTION_KEY)) throw new Error('[config] TOKEN_ENCRYPTION_KEY must be a 64-character hex key when Google OAuth is enabled.');
if (env.TOKEN_ENCRYPTION_KEY && !/^[0-9a-f]{64}$/i.test(env.TOKEN_ENCRYPTION_KEY)) throw new Error('[config] Invalid TOKEN_ENCRYPTION_KEY.');

// Feature flags derived from configuration.
export const features = {
  googleOAuth: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
  openai: Boolean(env.OPENAI_API_KEY),
  groq: Boolean(env.GROQ_API_KEY),
  ai: Boolean(env.OPENAI_API_KEY || env.GROQ_API_KEY),
  demoLogin: env.ENABLE_DEMO_LOGIN,
  mockProvider: env.ENABLE_MOCK_PROVIDER,
};

export const aiEngine = features.groq ? 'groq' : features.openai ? 'openai' : 'local';

export default env;
