import crypto from 'node:crypto';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { toPublicUser, type ExpenseDatabase, type PublicUser } from './db.js';

export const AUTH_COOKIE_NAME = 'lf_token';
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface AuthenticatedRequest extends Request {
  user?: PublicUser;
}

interface JwtPayload {
  sub: string;
  email: string;
  iat: number;
  exp: number;
}

function getJwtSecret(override?: string): string {
  return (
    override?.trim() ||
    process.env.JWT_SECRET?.trim() ||
    process.env.INGEST_API_KEY?.trim() ||
    'ledgerflow-dev-jwt-secret-change-in-prod'
  );
}

export function generateWebhookToken(): string {
  return `lf_live_${crypto.randomBytes(16).toString('hex')}`;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `scrypt:${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string | null
): Promise<boolean> {
  if (!storedHash || !storedHash.startsWith('scrypt:')) {
    return false;
  }
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padLen = (4 - (input.length % 4)) % 4;
  const padded =
    input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function signAuthToken(
  user: { id: string; email: string },
  secretOverride?: string
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      iat: nowSec,
      exp: nowSec + TOKEN_TTL_SECONDS,
    } satisfies JwtPayload)
  );
  const signingInput = `${header}.${payload}`;
  const signature = base64UrlEncode(
    crypto
      .createHmac('sha256', getJwtSecret(secretOverride))
      .update(signingInput)
      .digest()
  );
  return `${signingInput}.${signature}`;
}

export function verifyAuthToken(
  token: string,
  secretOverride?: string
): JwtPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  if (!header || !payload || !sig) return null;

  const signingInput = `${header}.${payload}`;
  const expectedSig = base64UrlEncode(
    crypto
      .createHmac('sha256', getJwtSecret(secretOverride))
      .update(signingInput)
      .digest()
  );

  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(payload)) as JwtPayload;
    if (!parsed.sub || !parsed.exp) return null;
    if (Math.floor(Date.now() / 1000) >= parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

export function extractTokenFromRequest(req: Request): string | null {
  const authHeader = req.header('authorization');
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (token) return token;
  }

  const cookies = parseCookies(req.header('cookie'));
  if (cookies[AUTH_COOKIE_NAME]) {
    return cookies[AUTH_COOKIE_NAME];
  }

  if (typeof req.query?.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }

  return null;
}

function setAuthCookie(res: Response, token: string): void {
  const isProd = process.env.NODE_ENV === 'production';
  const parts = [
    `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${TOKEN_TTL_SECONDS}`,
    isProd ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isProd) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearAuthCookie(res: Response): void {
  const isProd = process.env.NODE_ENV === 'production';
  const parts = [
    `${AUTH_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    isProd ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isProd) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function createAuthMiddleware(
  db: ExpenseDatabase,
  jwtSecretOverride?: string
) {
  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ) => {
    const token = extractTokenFromRequest(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const payload = verifyAuthToken(token, jwtSecretOverride);
    if (!payload) {
      res.status(401).json({ error: 'Invalid or expired session token' });
      return;
    }

    const user = await db.getUserById(payload.sub);
    if (!user) {
      res.status(401).json({ error: 'User account not found' });
      return;
    }

    req.user = toPublicUser(user);
    next();
  };
}

export function createAuthRouter(
  db: ExpenseDatabase,
  jwtSecretOverride?: string
) {
  const router = express.Router();
  const requireAuth = createAuthMiddleware(db, jwtSecretOverride);

  router.post('/register', async (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const email =
      typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Valid email address is required' });
      return;
    }
    if (password.length < 6) {
      res
        .status(400)
        .json({ error: 'Password must be at least 6 characters long' });
      return;
    }

    const existing = await db.getUserByEmail(email);
    if (existing) {
      res
        .status(409)
        .json({ error: 'An account with this email already exists' });
      return;
    }

    const passwordHash = await hashPassword(password);
    const webhookToken = generateWebhookToken();
    const user = await db.createUser({
      email,
      name: name || email.split('@')[0],
      passwordHash,
      webhookToken,
    });

    const token = signAuthToken(user, jwtSecretOverride);
    setAuthCookie(res, token);

    res.status(201).json({
      token,
      user: toPublicUser(user),
    });
  });

  router.post('/login', async (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const email =
      typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required' });
      return;
    }

    const user = await db.getUserByEmail(email);
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const token = signAuthToken(user, jwtSecretOverride);
    setAuthCookie(res, token);

    res.json({
      token,
      user: toPublicUser(user),
    });
  });

  router.post('/logout', (_req: Request, res: Response) => {
    clearAuthCookie(res);
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.user });
  });

  router.post(
    '/regenerate-token',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const userId = req.user!.id;
      const newToken = generateWebhookToken();
      const updated = await db.updateUserWebhookToken(userId, newToken);
      if (!updated) {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      const publicUser = toPublicUser(updated);
      res.json({
        webhookToken: publicUser.webhookToken,
        user: publicUser,
      });
    }
  );

  return router;
}
