import crypto from 'node:crypto';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { config } from './config.js';

const COOKIE = 'muchosblock_session';
// The single panel process owns sessions. Restarting it revokes all credentials.
const sessions = new Map();

function sessionKey(token) {
  return crypto.createHmac('sha256', config.secret).update(token).digest('hex');
}

function revoke(key) {
  const session = sessions.get(key);
  if (!session) return;
  sessions.delete(key);
  clearTimeout(session.timer);
  for (const ws of session.sockets) ws.close(4001, 'Session expired');
}

export function createSession() {
  const token = crypto.randomBytes(32).toString('base64url');
  const key = sessionKey(token);
  const timer = setTimeout(() => revoke(key), config.sessionTtlMs);
  timer.unref();
  sessions.set(key, { expires: Date.now() + config.sessionTtlMs, timer, sockets: new Set() });
  return token;
}

function lookup(token) {
  if (typeof token !== 'string' || token.length !== 43) return;
  const key = sessionKey(token);
  const session = sessions.get(key);
  if (session && session.expires <= Date.now()) return revoke(key);
  return session;
}

export function verifySession(token) {
  return !!lookup(token);
}

export function validPassword(password) {
  if (typeof password !== 'string') return false;
  const value = password.trim();
  return (
    [...value].length >= 15 &&
    new Set(value).size >= 6 &&
    !/^(?:password|motdepasse|changeme|admin|1234567890|abcdefghijklmnopqrstuvwxyz)\d*$/i.test(value)
  );
}

export function checkPassword(candidate) {
  if (!validPassword(config.password) || typeof candidate !== 'string') return false;
  const digest = (value) => crypto.createHash('sha256').update(value).digest();
  return crypto.timingSafeEqual(digest(candidate), digest(config.password));
}

export function loginLimiter() {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => ipKeyGenerator(req.ip),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many login attempts. Please try again later.' },
  });
}

function requestToken(req) {
  if (req.cookies) return req.cookies[COOKIE];
  // WebSocket upgrades bypass Express and cookie-parser.
  return req.headers.cookie?.match(/(?:^|;\s*)muchosblock_session=([\w-]{43})(?:;|$)/)?.[1];
}

export function isAuthenticatedRequest(req) {
  return verifySession(requestToken(req));
}

export function bindSessionSocket(req, ws) {
  const session = lookup(requestToken(req));
  if (!session) {
    ws.close(4001, 'Session expired');
    return false;
  }
  session.sockets.add(ws);
  ws.once('close', () => session.sockets.delete(ws));
  return true;
}

export function requireAuth(req, res, next) {
  if (isAuthenticatedRequest(req)) return next();
  res.status(401).json({ error: 'Not authenticated' });
}

export function sameOrigin(req, expected) {
  if (req.headers.origin) return req.headers.origin === expected;
  // Browsers send Origin on POSTs and WebSocket upgrades. Allow non-browser clients.
  return !req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin';
}

export function protectApi(req, res, next) {
  res.set('Cache-Control', 'no-store');
  const origin = req.protocol + '://' + req.headers.host;
  if (config.origin && origin !== config.origin) return res.status(403).json({ error: 'Use the configured panel URL' });
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !sameOrigin(req, origin))
    return res.status(403).json({ error: 'Cross-origin request rejected' });
  next();
}

function revokeRequest(req) {
  const token = requestToken(req);
  if (token) revoke(sessionKey(token));
}

export function setSessionCookie(req, res, token) {
  revokeRequest(req);
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure,
    maxAge: config.sessionTtlMs,
    path: '/',
  });
}

export function clearSessionCookie(req, res) {
  revokeRequest(req);
  res.clearCookie(COOKIE, { path: '/', httpOnly: true, sameSite: 'lax', secure: req.secure });
}
