import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  CloudUser,
  ExtensionSyncLeadInput,
  LeadStatus,
  SavedSegmentFilters,
  WebsiteEnrichmentEntry,
} from './src/types.ts';
import {
  checkDirectusHealth,
  directusBulkDeleteLeads,
  directusBulkUpdateLeads,
  directusCreateCampaign,
  directusCreateLead,
  directusCreateSegment,
  directusCreateToken,
  directusDeduplicateLeads,
  directusDeleteCampaign,
  directusDeleteLead,
  directusDeleteSegment,
  directusGetAccountUsage,
  directusGetExtensionEntitlements,
  directusGetMe,
  directusIngestExtensionBatch,
  directusListCampaigns,
  directusListLeads,
  directusListSegments,
  directusListSyncLogs,
  directusListTokens,
  directusLogin,
  directusLogout,
  directusRefresh,
  directusRegister,
  directusRevokeToken,
  directusUpdateLead,
  isDirectusConfigured,
} from './server/directusClient.ts';
import {
  sandboxBulkDeleteLeads,
  sandboxBulkUpdateLeads,
  sandboxCreateCampaign,
  sandboxCreateLead,
  sandboxCreateSegment,
  sandboxCreateToken,
  sandboxDeduplicateLeads,
  sandboxDeleteCampaign,
  sandboxDeleteLead,
  sandboxDeleteSegment,
  sandboxGetAccountUsage,
  sandboxGetExtensionEntitlements,
  sandboxGetMe,
  sandboxIngestExtensionBatch,
  sandboxListCampaigns,
  sandboxListLeads,
  sandboxListSegments,
  sandboxListSyncLogs,
  sandboxListTokens,
  sandboxLogin,
  sandboxLogout,
  sandboxRegister,
  sandboxRevokeToken,
  sandboxUpdateLead,
} from './server/sandboxStore.ts';
import {
  buildServerLeadsCsv,
  checkRateLimit,
} from './server/plans.ts';
import {
  ALLOWED_LEAD_STATUSES,
  generateExtensionToken,
  hashToken,
  isValidId,
  normalizeValidId,
  sanitizeLeadIds,
  sanitizeLeadInput,
  sanitizeSegmentFilters,
  sanitizeString,
} from './server/validation.ts';
import { buildExtensionZip } from './server/zipExtension.ts';
import {
  executeLeadsQuery,
  filterAndSortLeads,
  getCachedOwnerCampaignLeads,
  getCachedOwnerLeads,
  invalidateOwnerLeadsCache,
  matchesCampaignId,
  parseLeadsQueryParams,
  removeLeadsFromOwnerCache,
  upsertLeadsInOwnerCache,
} from './server/leadsQuery.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface AuthedRequest extends Request {
  authUser?: CloudUser;
  authToken?: string;
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

function getAllowedExtensionOrigin(req: Request): string | null {
  const origin = req.headers.origin;
  if (!origin) return null;

  if (/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) {
    return origin;
  }

  const configured = (process.env.EXTENSION_ALLOWED_ORIGINS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  if (configured.includes(origin)) {
    return origin;
  }

  // Also allow the web app's own origin (used by the built-in Live Sync Tester)
  const appOrigin = resolvePublicAppOrigin(req);
  if (appOrigin && origin === appOrigin) {
    return origin;
  }
  return null;
}

function enforceExtensionOrigin(req: Request, res: Response): boolean {
  const allowedOrigin = getAllowedExtensionOrigin(req);
  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
  }
  return true;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function enforceRateLimit(
  res: Response,
  bucketKey: string,
  maxRequests: number,
  windowMs: number
): boolean {
  const result = checkRateLimit(bucketKey, maxRequests, windowMs);
  if (!result.allowed) {
    res.setHeader('Retry-After', String(result.retryAfterSeconds));
    res.status(429).json({
      error: `Too many requests. Please wait ${result.retryAfterSeconds}s and try again.`,
    });
    return false;
  }
  return true;
}

async function getOwnerUsage(req: AuthedRequest) {
  const ownerId = req.authUser!.id;
  return isDirectusConfigured()
    ? await directusGetAccountUsage(ownerId, req.authToken!, req.authUser?.plan)
    : sandboxGetAccountUsage(ownerId);
}

async function loadOwnerLeadsSnapshot(
  ownerId: string,
  userToken: string,
  forceRefresh = false
) {
  return getCachedOwnerLeads(
    ownerId,
    async () =>
      isDirectusConfigured()
        ? await directusListLeads(ownerId, userToken, undefined, { fetchAll: true })
        : sandboxListLeads(ownerId),
    { forceRefresh }
  );
}

async function loadOwnerCampaignLeadsSnapshot(
  ownerId: string,
  userToken: string,
  campaignId: string,
  forceRefresh = false
) {
  return getCachedOwnerCampaignLeads(
    ownerId,
    campaignId,
    async () =>
      isDirectusConfigured()
        ? await directusListLeads(ownerId, userToken, campaignId, { fetchAll: true })
        : sandboxListLeads(ownerId, campaignId),
    { forceRefresh }
  );
}

function resolvePublicAppOrigin(req: Request): string | null {
  const envUrl = (process.env.APP_URL || '').trim();
  if (envUrl && envUrl !== 'MY_APP_URL') {
    try {
      const parsed = new URL(envUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // fall through to request headers
    }
  }

  const forwardedHost =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : '';
  const rawHost = forwardedHost || req.get('host') || '';
  if (!rawHost || !/^[a-z0-9.-]+(:\d{1,5})?$/i.test(rawHost)) {
    return null;
  }

  const forwardedProto =
    typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim().toLowerCase()
      : '';
  const isLocal =
    rawHost.startsWith('localhost') || rawHost.startsWith('127.0.0.1');
  const proto =
    forwardedProto === 'https' || forwardedProto === 'http'
      ? forwardedProto
      : isLocal
        ? 'http'
        : 'https';
  return `${proto}://${rawHost}`;
}

const ACCESS_COOKIE_NAME = 'mlc_token';
const REFRESH_COOKIE_NAME = 'mlc_refresh';
const ACCESS_COOKIE_MAX_AGE = 60 * 60 * 24 * 7; // 7 days
const REFRESH_COOKIE_MAX_AGE = 60 * 60 * 24 * 30; // 30 days
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const cookies: Record<string, string> = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const forwardedProto =
    typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim().toLowerCase()
      : '';
  if (forwardedProto === 'https') return true;
  const host = (
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : '') ||
    req.get('host') ||
    ''
  ).toLowerCase();
  if (host.startsWith('localhost') || host.startsWith('127.0.0.1')) {
    return false;
  }
  const envUrl = (process.env.APP_URL || '').trim().toLowerCase();
  return envUrl.startsWith('https://');
}

function buildCookieString(
  name: string,
  value: string,
  maxAgeSeconds: number,
  https: boolean
): string {
  const encoded = encodeURIComponent(value);
  if (https) {
    return `${name}=${encoded}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSeconds}`;
  }
  return `${name}=${encoded}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

function setSessionCookies(
  req: Request,
  res: Response,
  tokens: { accessToken: string; refreshToken?: string }
) {
  const https = isHttpsRequest(req);
  res.append(
    'Set-Cookie',
    buildCookieString(ACCESS_COOKIE_NAME, tokens.accessToken, ACCESS_COOKIE_MAX_AGE, https)
  );
  if (tokens.refreshToken) {
    res.append(
      'Set-Cookie',
      buildCookieString(
        REFRESH_COOKIE_NAME,
        tokens.refreshToken,
        REFRESH_COOKIE_MAX_AGE,
        https
      )
    );
  }
}

function clearSessionCookies(req: Request, res: Response) {
  const https = isHttpsRequest(req);
  res.append('Set-Cookie', buildCookieString(ACCESS_COOKIE_NAME, '', 0, https));
  res.append('Set-Cookie', buildCookieString(REFRESH_COOKIE_NAME, '', 0, https));
}

function verifyCookieMutationOrigin(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'MapLeadCloud') {
    return true;
  }
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost =
      typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim().toLowerCase()
        : '';
    const directHost = (req.get('host') || '').toLowerCase();
    return Boolean(
      originHost && (originHost === forwardedHost || originHost === directHost)
    );
  } catch {
    return false;
  }
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const bearerToken = extractBearerToken(req);
  const cookies = parseCookies(req);
  const cookieAccessToken = cookies[ACCESS_COOKIE_NAME] || null;
  const cookieRefreshToken = cookies[REFRESH_COOKIE_NAME] || null;

  const usedCookie = !bearerToken;
  const token = bearerToken || cookieAccessToken;

  if (usedCookie && MUTATING_METHODS.has(req.method.toUpperCase())) {
    if (!verifyCookieMutationOrigin(req)) {
      res.status(403).json({ error: 'Request origin verification failed.' });
      return;
    }
  }

  if (!token && !cookieRefreshToken) {
    res.status(401).json({ error: 'Please sign in to access this workspace.' });
    return;
  }

  try {
    if (isDirectusConfigured()) {
      if (token) {
        try {
          const user = await directusGetMe(token);
          req.authUser = user;
          req.authToken = token;
          next();
          return;
        } catch {
          // Access token may have expired; fall through to refresh token if present
        }
      }

      if (cookieRefreshToken) {
        const refreshed = await directusRefresh(cookieRefreshToken);
        const user = await directusGetMe(refreshed.accessToken);
        setSessionCookies(req, res, {
          accessToken: refreshed.accessToken,
          refreshToken: refreshed.refreshToken || cookieRefreshToken,
        });
        req.authUser = user;
        req.authToken = refreshed.accessToken;
        next();
        return;
      }

      if (usedCookie) {
        clearSessionCookies(req, res);
      }
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }

    if (!token) {
      if (usedCookie) clearSessionCookies(req, res);
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }

    const user = sandboxGetMe(token);
    if (!user) {
      if (usedCookie) clearSessionCookies(req, res);
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }
    req.authUser = user;
    req.authToken = token;
    next();
  } catch {
    if (usedCookie) {
      clearSessionCookies(req, res);
    }
    res.status(401).json({ error: 'Authentication failed. Please sign in again.' });
  }
}

function sendError(res: Response, err: unknown, fallback = 'Internal server error.') {
  const typed = err as Error & { status?: number };
  const status = typeof typed?.status === 'number' ? typed.status : 500;
  const message = typed?.message || fallback;
  res.status(status).json({ error: message });
}

function parseKeywords(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .filter((item): item is string => typeof item === 'string')
          .map((item) => sanitizeString(item, 200))
          .filter(Boolean)
      )
    ).slice(0, 50);
  }
  if (typeof raw === 'string') {
    return Array.from(
      new Set(
        raw
          .split(/[\n,]+/)
          .map((item) => sanitizeString(item, 200))
          .filter(Boolean)
      )
    ).slice(0, 50);
  }
  return [];
}

async function createServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '4mb' }));

  // Service health
  app.get('/api/status', async (_req, res) => {
    const health = await checkDirectusHealth();
    res.json({
      ready: health.configured ? health.reachable : true,
    });
  });

  // Public download of the universal, Chrome Web Store-ready Chrome extension (.zip)
  // Contains ONLY the public app domain (zero user tokens or personal data).
  const handleExtensionDownload = (req: Request, res: Response) => {
    if (!enforceRateLimit(res, `ext:dl:${getClientIp(req)}`, 60, 10 * 60_000)) {
      return;
    }
    try {
      const extDir = path.resolve(__dirname, 'chrome-extension');
      const appOrigin = resolvePublicAppOrigin(req);
      const overrides: Record<string, string> = {};

      // Bake only the public app domain into manifest host_permissions & bridge content_script
      const manifestPath = path.join(extDir, 'manifest.json');
      if (fs.existsSync(manifestPath)) {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        if (appOrigin) {
          const originPattern = `${appOrigin}/*`;
          const hostPerms = Array.isArray(manifest.host_permissions)
            ? [...manifest.host_permissions]
            : [];
          if (!hostPerms.includes(originPattern)) {
            hostPerms.push(originPattern);
          }
          manifest.host_permissions = hostPerms;

          const contentScripts = Array.isArray(manifest.content_scripts)
            ? [...manifest.content_scripts]
            : [];
          contentScripts.push({
            matches: [originPattern],
            js: ['bridge.js'],
            run_at: 'document_idle',
          });
          manifest.content_scripts = contentScripts;
        }
        overrides['manifest.json'] = JSON.stringify(manifest, null, 2);
      }

      // Public app URL only — identical for all users (no tokens or account info)
      if (appOrigin) {
        overrides['cloud-config.json'] = JSON.stringify(
          { apiBaseUrl: appOrigin },
          null,
          2
        );
      }

      const zipBuffer = buildExtensionZip(extDir, 'megalead-chrome-extension', overrides);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="megalead-chrome-extension.zip"'
      );
      res.setHeader('Cache-Control', 'no-store');
      res.send(zipBuffer);
    } catch (err) {
      sendError(res, err, 'Could not package Chrome extension.');
    }
  };

  app.get('/api/extension/download', handleExtensionDownload);
  app.get('/download/extension', handleExtensionDownload);
  app.get('/megalead-chrome-extension.zip', handleExtensionDownload);

  // Auth routes
  app.post('/api/auth/register', async (req, res) => {
    if (!enforceRateLimit(res, `auth:reg:${getClientIp(req)}`, 10, 15 * 60_000)) {
      return;
    }
    try {
      const email = sanitizeString(req.body?.email, 254).toLowerCase();
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const first_name = sanitizeString(req.body?.first_name, 80);
      const last_name = sanitizeString(req.body?.last_name, 80);

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters long.' });
        return;
      }
      if (!first_name) {
        res.status(400).json({ error: 'First name is required.' });
        return;
      }

      const result = isDirectusConfigured()
        ? await directusRegister({ email, password, first_name, last_name })
        : sandboxRegister({ email, password, first_name, last_name });

      setSessionCookies(req, res, {
        accessToken: result.accessToken,
        refreshToken:
          'refreshToken' in result && typeof result.refreshToken === 'string'
            ? result.refreshToken
            : undefined,
      });

      res.status(201).json({
        accessToken: result.accessToken,
        user: result.user,
      });
    } catch (err) {
      sendError(res, err, 'Could not create account.');
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    if (!enforceRateLimit(res, `auth:login:${getClientIp(req)}`, 25, 15 * 60_000)) {
      return;
    }
    try {
      const email = sanitizeString(req.body?.email, 254).toLowerCase();
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const result = isDirectusConfigured()
        ? await directusLogin(email, password)
        : sandboxLogin(email, password);

      setSessionCookies(req, res, {
        accessToken: result.accessToken,
        refreshToken:
          'refreshToken' in result && typeof result.refreshToken === 'string'
            ? result.refreshToken
            : undefined,
      });

      res.json({
        accessToken: result.accessToken,
        user: result.user,
      });
    } catch (err) {
      sendError(res, err, 'Invalid email or password.');
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    const bearerToken = extractBearerToken(req);
    if (!bearerToken && !verifyCookieMutationOrigin(req)) {
      res.status(403).json({ error: 'Request origin verification failed.' });
      return;
    }

    const cookies = parseCookies(req);
    const accessToken = bearerToken || cookies[ACCESS_COOKIE_NAME];
    const refreshToken = cookies[REFRESH_COOKIE_NAME];

    if (isDirectusConfigured()) {
      if (refreshToken) {
        await directusLogout(refreshToken);
      }
    } else if (accessToken) {
      sandboxLogout(accessToken);
    }

    clearSessionCookies(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ user: req.authUser });
  });

  // Authoritative server-side plan & monthly quota summary
  app.get('/api/account/usage', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const usage = await getOwnerUsage(req);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ data: usage });
    } catch (err) {
      sendError(res, err, 'Failed to load account usage.');
    }
  });

  // Campaigns CRUD
  app.get('/api/campaigns', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const ownerId = req.authUser!.id;
      const data = isDirectusConfigured()
        ? await directusListCampaigns(ownerId, req.authToken!)
        : sandboxListCampaigns(ownerId);
      res.json({ data });
    } catch (err) {
      sendError(res, err, 'Failed to load campaigns.');
    }
  });

  app.post('/api/campaigns', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const name = sanitizeString(req.body?.name, 160);
      const keywords = parseKeywords(req.body?.keywords);

      if (!name) {
        res.status(400).json({ error: 'Campaign name is required.' });
        return;
      }

      const usage = await getOwnerUsage(req);
      if (usage.campaigns_count >= usage.limits.maxCampaigns) {
        res.status(402).json({
          error: `Campaign limit reached (${usage.campaigns_count}/${usage.limits.maxCampaigns} on ${usage.plan_label} plan). Delete an older campaign or upgrade your plan.`,
        });
        return;
      }

      const ownerId = req.authUser!.id;
      const created = isDirectusConfigured()
        ? await directusCreateCampaign(ownerId, req.authToken!, {
            name,
            keywords,
            source: 'manual',
          })
        : sandboxCreateCampaign(ownerId, {
            name,
            keywords,
            source: 'manual',
          });

      res.status(201).json({ data: created });
    } catch (err) {
      sendError(res, err, 'Failed to create campaign.');
    }
  });

  app.delete('/api/campaigns/:id', requireAuth, async (req: AuthedRequest, res) => {
    if (!enforceRateLimit(res, `camp:del:${req.authUser!.id}`, 20, 60_000)) return;
    try {
      const campaignId = req.params.id;
      if (!isValidId(campaignId)) {
        res.status(400).json({ error: 'Invalid campaign ID.' });
        return;
      }

      const rawDeleteLeads = req.query?.delete_leads ?? req.body?.delete_leads;
      const deleteLeads =
        rawDeleteLeads === true || rawDeleteLeads === 'true' || rawDeleteLeads === '1';

      const ownerId = req.authUser!.id;
      let deletedLeadsCount = 0;
      let detachedLeadsCount = 0;

      if (isDirectusConfigured()) {
        const result = await directusDeleteCampaign(ownerId, req.authToken!, campaignId, {
          deleteLeads,
        });
        deletedLeadsCount = result.deletedLeadsCount;
        detachedLeadsCount = result.detachedLeadsCount;
      } else {
        const result = sandboxDeleteCampaign(ownerId, campaignId, { deleteLeads });
        if (!result.deleted) {
          res.status(404).json({ error: 'Campaign not found.' });
          return;
        }
        deletedLeadsCount = result.deletedLeadsCount;
        detachedLeadsCount = result.detachedLeadsCount;
      }
      invalidateOwnerLeadsCache(ownerId);
      res.json({ ok: true, deletedLeadsCount, detachedLeadsCount });
    } catch (err) {
      sendError(res, err, 'Failed to delete campaign.');
    }
  });

  // Leads CRUD (Standard Server-Side Paginated & Filterable)
  app.get('/api/leads', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const ownerId = req.authUser!.id;
      const parsed = parseLeadsQueryParams(req.query as Record<string, unknown>);
      const snapshot = await loadOwnerLeadsSnapshot(
        ownerId,
        req.authToken!,
        parsed.refresh
      );

      let result;
      if (parsed.campaignId) {
        const hasCachedCampaignMatches = snapshot.leads.some((lead) =>
          matchesCampaignId(lead.campaign_id, parsed.campaignId!)
        );
        if (!hasCachedCampaignMatches && isDirectusConfigured()) {
          // Fallback directly to Directus SQL filter[campaign_id][_eq] in case role field
          // permissions omit campaign_id from the general list response or relation format differs.
          const campaignSnapshot = await loadOwnerCampaignLeadsSnapshot(
            ownerId,
            req.authToken!,
            parsed.campaignId,
            parsed.refresh
          );
          result = executeLeadsQuery(campaignSnapshot, parsed, {
            skipCampaignFilter: true,
          });
        } else {
          result = executeLeadsQuery(snapshot, parsed);
        }
      } else {
        result = executeLeadsQuery(snapshot, parsed);
      }

      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Failed to load leads.');
    }
  });

  app.post('/api/leads', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const sanitized = sanitizeLeadInput(req.body as ExtensionSyncLeadInput);
      if (!sanitized) {
        res.status(400).json({ error: 'Business name is required.' });
        return;
      }

      const usage = await getOwnerUsage(req);
      if (usage.remaining_leads_this_month <= 0) {
        res.status(402).json({
          error: `Monthly lead limit reached (${usage.leads_this_month}/${usage.limits.monthlyLeads} on ${usage.plan_label} plan). Upgrade your plan to add more leads.`,
        });
        return;
      }

      const campaignId = normalizeValidId(req.body?.campaign_id);

      const ownerId = req.authUser!.id;
      const leadPayload = {
        ...sanitized,
        campaign_id: campaignId,
        lead_status: 'new' as LeadStatus,
        tags: Array.isArray(req.body?.tags)
          ? req.body.tags
              .filter((t: unknown) => typeof t === 'string')
              .map((t: string) => sanitizeString(t, 40))
              .filter(Boolean)
              .slice(0, 10)
          : [],
        notes: sanitizeString(req.body?.notes, 2000),
      };

      const created = isDirectusConfigured()
        ? await directusCreateLead(ownerId, req.authToken!, leadPayload)
        : sandboxCreateLead(ownerId, leadPayload);

      upsertLeadsInOwnerCache(ownerId, [created]);
      res.status(201).json({ data: created });
    } catch (err) {
      sendError(res, err, 'Failed to save lead.');
    }
  });

  app.patch('/api/leads/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const leadId = req.params.id;
      if (!isValidId(leadId)) {
        res.status(400).json({ error: 'Invalid lead ID.' });
        return;
      }

      const patch: { lead_status?: LeadStatus; notes?: string; tags?: string[] } = {};
      if (req.body?.lead_status !== undefined) {
        if (!ALLOWED_LEAD_STATUSES.includes(req.body.lead_status)) {
          res.status(400).json({ error: 'Invalid lead status.' });
          return;
        }
        patch.lead_status = req.body.lead_status;
      }
      if (req.body?.notes !== undefined) {
        patch.notes = sanitizeString(req.body.notes, 2000);
      }
      if (Array.isArray(req.body?.tags)) {
        patch.tags = req.body.tags
          .filter((t: unknown) => typeof t === 'string')
          .map((t: string) => sanitizeString(t, 40))
          .filter(Boolean)
          .slice(0, 10);
      }

      const ownerId = req.authUser!.id;
      const updated = isDirectusConfigured()
        ? await directusUpdateLead(ownerId, req.authToken!, leadId, patch)
        : sandboxUpdateLead(ownerId, leadId, patch);

      if (!updated) {
        res.status(404).json({ error: 'Lead not found.' });
        return;
      }
      upsertLeadsInOwnerCache(ownerId, [updated]);
      res.json({ data: updated });
    } catch (err) {
      sendError(res, err, 'Failed to update lead.');
    }
  });

  app.delete('/api/leads/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const leadId = req.params.id;
      if (!isValidId(leadId)) {
        res.status(400).json({ error: 'Invalid lead ID.' });
        return;
      }

      const ownerId = req.authUser!.id;
      if (isDirectusConfigured()) {
        await directusDeleteLead(ownerId, req.authToken!, leadId);
      } else {
        const deleted = sandboxDeleteLead(ownerId, leadId);
        if (!deleted) {
          res.status(404).json({ error: 'Lead not found.' });
          return;
        }
      }
      removeLeadsFromOwnerCache(ownerId, [leadId]);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 'Failed to delete lead.');
    }
  });

  // Bulk Leads Actions, Cross-Campaign Deduplication & Server-Gated CSV Export
  app.post('/api/leads/bulk-update', requireAuth, async (req: AuthedRequest, res) => {
    if (!enforceRateLimit(res, `bulk:${req.authUser!.id}`, 30, 60_000)) return;
    try {
      const leadIds = sanitizeLeadIds(req.body?.lead_ids, 500);
      if (leadIds.length === 0) {
        res.status(400).json({ error: 'Select at least one valid lead.' });
        return;
      }

      const patch: { lead_status?: LeadStatus; add_tag?: string; remove_tag?: string } = {};
      if (req.body?.lead_status !== undefined && req.body.lead_status !== '') {
        if (!ALLOWED_LEAD_STATUSES.includes(req.body.lead_status)) {
          res.status(400).json({ error: 'Invalid lead status.' });
          return;
        }
        patch.lead_status = req.body.lead_status;
      }
      if (typeof req.body?.add_tag === 'string') {
        const cleanAdd = sanitizeString(req.body.add_tag, 40);
        if (cleanAdd) patch.add_tag = cleanAdd;
      }
      if (typeof req.body?.remove_tag === 'string') {
        const cleanRemove = sanitizeString(req.body.remove_tag, 40);
        if (cleanRemove) patch.remove_tag = cleanRemove;
      }

      if (!patch.lead_status && !patch.add_tag && !patch.remove_tag) {
        res.status(400).json({ error: 'No bulk update action provided.' });
        return;
      }

      const ownerId = req.authUser!.id;
      const updated = isDirectusConfigured()
        ? await directusBulkUpdateLeads(ownerId, req.authToken!, leadIds, patch)
        : sandboxBulkUpdateLeads(ownerId, leadIds, patch);

      upsertLeadsInOwnerCache(ownerId, updated);
      res.json({ data: updated, updatedCount: updated.length });
    } catch (err) {
      sendError(res, err, 'Failed to bulk update leads.');
    }
  });

  app.post('/api/leads/bulk-delete', requireAuth, async (req: AuthedRequest, res) => {
    if (!enforceRateLimit(res, `bulk:${req.authUser!.id}`, 30, 60_000)) return;
    try {
      const leadIds = sanitizeLeadIds(req.body?.lead_ids, 500);
      if (leadIds.length === 0) {
        res.status(400).json({ error: 'Select at least one valid lead.' });
        return;
      }

      const ownerId = req.authUser!.id;
      const deletedCount = isDirectusConfigured()
        ? await directusBulkDeleteLeads(ownerId, req.authToken!, leadIds)
        : sandboxBulkDeleteLeads(ownerId, leadIds);

      removeLeadsFromOwnerCache(ownerId, leadIds);
      res.json({ ok: true, deletedCount });
    } catch (err) {
      sendError(res, err, 'Failed to bulk delete leads.');
    }
  });

  app.post('/api/leads/deduplicate', requireAuth, async (req: AuthedRequest, res) => {
    if (!enforceRateLimit(res, `dedupe:${req.authUser!.id}`, 10, 60_000)) return;
    try {
      const ownerId = req.authUser!.id;
      const summary = isDirectusConfigured()
        ? await directusDeduplicateLeads(ownerId, req.authToken!)
        : sandboxDeduplicateLeads(ownerId);

      invalidateOwnerLeadsCache(ownerId);
      res.json({ ok: true, ...summary });
    } catch (err) {
      sendError(res, err, 'Failed to merge duplicate leads.');
    }
  });

  app.post('/api/leads/export', requireAuth, async (req: AuthedRequest, res) => {
    if (!enforceRateLimit(res, `export:${req.authUser!.id}`, 15, 60_000)) return;
    try {
      const ownerId = req.authUser!.id;
      const rawExportCampaign = req.body?.campaign_id;
      const campaignId =
        rawExportCampaign !== undefined &&
        rawExportCampaign !== null &&
        rawExportCampaign !== 'all'
          ? normalizeValidId(rawExportCampaign) ?? undefined
          : undefined;

      const usage = await getOwnerUsage(req);
      const maxRows = usage.limits.maxExportRows;
      const isUnlimited = maxRows === null;

      const requestedIds = Array.isArray(req.body?.lead_ids)
        ? sanitizeLeadIds(req.body.lead_ids, isUnlimited ? 50_000 : 5000)
        : [];

      const exportFilters =
        req.body?.filters && typeof req.body.filters === 'object' && !Array.isArray(req.body.filters)
          ? (sanitizeSegmentFilters(req.body.filters) as SavedSegmentFilters)
          : null;

      let activeSnapshot = await loadOwnerLeadsSnapshot(ownerId, req.authToken!, false);
      let scopedLeads = campaignId
        ? activeSnapshot.leads.filter((lead) => matchesCampaignId(lead.campaign_id, campaignId))
        : activeSnapshot.leads;

      if (campaignId && scopedLeads.length === 0 && isDirectusConfigured()) {
        activeSnapshot = await loadOwnerCampaignLeadsSnapshot(
          ownerId,
          req.authToken!,
          campaignId,
          false
        );
        scopedLeads = activeSnapshot.leads;
      }

      let targetLeads = scopedLeads;
      if (requestedIds.length > 0) {
        const orderIndex = new Map(requestedIds.map((id, idx) => [id, idx]));
        targetLeads = scopedLeads
          .filter((lead) => orderIndex.has(lead.id))
          .sort((a, b) => (orderIndex.get(a.id) ?? 0) - (orderIndex.get(b.id) ?? 0));
      } else if (exportFilters) {
        targetLeads = filterAndSortLeads(
          scopedLeads,
          activeSnapshot.intelligenceById,
          exportFilters,
          exportFilters.sortBy || 'score_desc'
        );
      }

      if (targetLeads.length === 0) {
        res.status(400).json({ error: 'No matching leads available to export.' });
        return;
      }

      const truncated = maxRows !== null && targetLeads.length > maxRows;
      const exportedLeads = truncated && maxRows !== null ? targetLeads.slice(0, maxRows) : targetLeads;
      const csv = buildServerLeadsCsv(exportedLeads);
      const dateSlug = new Date().toISOString().slice(0, 10);

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="megalead-cloud-export-${dateSlug}.csv"`
      );
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Export-Row-Count', String(exportedLeads.length));
      res.setHeader('X-Export-Total-Requested', String(targetLeads.length));
      res.setHeader('X-Export-Limit', maxRows === null ? 'unlimited' : String(maxRows));
      res.setHeader('X-Export-Truncated', truncated ? '1' : '0');
      res.setHeader('X-Plan-Label', usage.plan_label);
      res.send(csv);
    } catch (err) {
      sendError(res, err, 'Failed to export leads.');
    }
  });

  // Saved Segments / Smart Views CRUD
  app.get('/api/segments', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const ownerId = req.authUser!.id;
      if (isDirectusConfigured()) {
        const result = await directusListSegments(ownerId, req.authToken!);
        res.json(result);
        return;
      }
      res.json({ data: sandboxListSegments(ownerId), cloudBacked: true });
    } catch (err) {
      sendError(res, err, 'Failed to load saved views.');
    }
  });

  app.post('/api/segments', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const name = sanitizeString(req.body?.name, 100);
      if (!name) {
        res.status(400).json({ error: 'View name is required.' });
        return;
      }
      const usage = await getOwnerUsage(req);
      if (usage.saved_views_count >= usage.limits.maxSavedSegments) {
        res.status(402).json({
          error: `Saved view limit reached (${usage.saved_views_count}/${usage.limits.maxSavedSegments} on ${usage.plan_label} plan). Remove an old view or upgrade your plan.`,
        });
        return;
      }
      const filters = sanitizeSegmentFilters(req.body?.filters) as SavedSegmentFilters;
      const ownerId = req.authUser!.id;

      if (isDirectusConfigured()) {
        const result = await directusCreateSegment(ownerId, req.authToken!, {
          name,
          filters,
        });
        res.status(result.cloudBacked ? 201 : 200).json(result);
        return;
      }
      const created = sandboxCreateSegment(ownerId, { name, filters });
      res.status(201).json({ data: created, cloudBacked: true });
    } catch (err) {
      sendError(res, err, 'Failed to save view.');
    }
  });

  app.delete('/api/segments/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const segmentId = req.params.id;
      if (!isValidId(segmentId)) {
        res.status(400).json({ error: 'Invalid view ID.' });
        return;
      }
      const ownerId = req.authUser!.id;
      if (isDirectusConfigured()) {
        const result = await directusDeleteSegment(ownerId, req.authToken!, segmentId);
        if (result.cloudBacked && !result.ok) {
          res.status(404).json({ error: 'Saved view not found.' });
          return;
        }
        res.json(result);
        return;
      }
      const deleted = sandboxDeleteSegment(ownerId, segmentId);
      if (!deleted) {
        res.status(404).json({ error: 'Saved view not found.' });
        return;
      }
      res.json({ ok: true, cloudBacked: true });
    } catch (err) {
      sendError(res, err, 'Failed to delete saved view.');
    }
  });

  // Extension Sync Tokens CRUD
  app.get('/api/tokens', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const ownerId = req.authUser!.id;
      const data = isDirectusConfigured()
        ? await directusListTokens(ownerId, req.authToken!)
        : sandboxListTokens(ownerId);
      res.json({ data });
    } catch (err) {
      sendError(res, err, 'Failed to load extension tokens.');
    }
  });

  app.post('/api/tokens', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const label = sanitizeString(req.body?.label, 100);
      if (!label) {
        res.status(400).json({ error: 'Device or browser label is required.' });
        return;
      }

      const usage = await getOwnerUsage(req);
      if (usage.active_tokens >= usage.limits.maxActiveTokens) {
        res.status(402).json({
          error: `Connected browser limit reached (${usage.active_tokens}/${usage.limits.maxActiveTokens} on ${usage.plan_label} plan). Revoke an existing token or upgrade your plan.`,
        });
        return;
      }

      const { rawToken, tokenPrefix, tokenHash } = generateExtensionToken();
      const ownerId = req.authUser!.id;

      const created = isDirectusConfigured()
        ? await directusCreateToken(ownerId, req.authToken!, {
            label,
            token_prefix: tokenPrefix,
            token_hash: tokenHash,
          })
        : sandboxCreateToken(ownerId, {
            label,
            token_prefix: tokenPrefix,
            token_hash: tokenHash,
          });

      res.status(201).json({
        data: created,
        plain_token: rawToken,
      });
    } catch (err) {
      sendError(res, err, 'Failed to create sync token.');
    }
  });

  app.delete('/api/tokens/:id', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const tokenId = req.params.id;
      if (!isValidId(tokenId)) {
        res.status(400).json({ error: 'Invalid token ID.' });
        return;
      }

      const ownerId = req.authUser!.id;
      if (isDirectusConfigured()) {
        await directusRevokeToken(ownerId, req.authToken!, tokenId);
      } else {
        const deleted = sandboxRevokeToken(ownerId, tokenId);
        if (!deleted) {
          res.status(404).json({ error: 'Token not found.' });
          return;
        }
      }
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 'Failed to revoke token.');
    }
  });

  app.get('/api/sync-logs', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const ownerId = req.authUser!.id;
      const data = isDirectusConfigured()
        ? await directusListSyncLogs(ownerId, req.authToken!).catch(() => [])
        : sandboxListSyncLogs(ownerId);
      res.json({ data });
    } catch (err) {
      sendError(res, err, 'Failed to load sync logs.');
    }
  });

  // Chrome Extension Entitlements & Plan Quota Check
  app.options('/api/extension/entitlements', (req, res) => {
    const allowedOrigin = getAllowedExtensionOrigin(req);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    res.sendStatus(204);
  });

  app.get('/api/extension/entitlements', async (req, res) => {
    if (!enforceExtensionOrigin(req, res)) return;
    try {
      const rawToken = extractBearerToken(req);
      if (!rawToken || !rawToken.startsWith('mlk_')) {
        res.status(401).json({ error: 'Invalid extension sync token.' });
        return;
      }
      const tokenHash = hashToken(rawToken);
      if (!enforceRateLimit(res, `ext:ent:${tokenHash}`, 60, 60_000)) return;

      const entitlements = isDirectusConfigured()
        ? await directusGetExtensionEntitlements(tokenHash)
        : sandboxGetExtensionEntitlements(tokenHash);

      res.setHeader('Cache-Control', 'no-store');
      res.json(entitlements);
    } catch (err) {
      sendError(res, err, 'Could not verify account entitlements.');
    }
  });

  // Chrome Extension Ingest Endpoint (accepts native content.js + popup.js storage shape)
  app.options('/api/extension/sync', (req, res) => {
    const allowedOrigin = getAllowedExtensionOrigin(req);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    res.sendStatus(204);
  });

  app.post('/api/extension/sync', async (req, res) => {
    if (!enforceExtensionOrigin(req, res)) return;

    try {
      const rawToken = extractBearerToken(req);
      if (!rawToken || !rawToken.startsWith('mlk_')) {
        res.status(401).json({ error: 'Invalid extension sync token.' });
        return;
      }

      const tokenHash = hashToken(rawToken);
      if (!enforceRateLimit(res, `ext:sync:${tokenHash}`, 45, 60_000)) return;

      const rawLeads = req.body?.leads;
      if (!Array.isArray(rawLeads) || rawLeads.length === 0) {
        res.status(400).json({ error: 'Leads array is empty or invalid.' });
        return;
      }
      if (rawLeads.length > 200) {
        res.status(400).json({ error: 'Maximum 200 leads per sync batch.' });
        return;
      }

      const websiteEnrichment =
        req.body?.websiteEnrichment &&
        typeof req.body.websiteEnrichment === 'object' &&
        !Array.isArray(req.body.websiteEnrichment)
          ? (req.body.websiteEnrichment as Record<string, WebsiteEnrichmentEntry>)
          : undefined;

      const sanitizedLeads = rawLeads
        .map((item) =>
          sanitizeLeadInput(item as ExtensionSyncLeadInput, websiteEnrichment)
        )
        .filter((item): item is NonNullable<typeof item> => item !== null);

      if (sanitizedLeads.length === 0) {
        res.status(400).json({ error: 'No valid leads (with a business name) found in batch.' });
        return;
      }

      const explicitKeywords = parseKeywords(req.body?.keywords);
      const leadKeywords = sanitizedLeads
        .map((l) => l.keyword)
        .filter(Boolean);
      const keywords = Array.from(new Set([...explicitKeywords, ...leadKeywords])).slice(0, 50);

      const campaignName =
        sanitizeString(req.body?.campaign_name, 160) ||
        keywords[0] ||
        'Google Maps Extraction';
      const extensionVersion =
        sanitizeString(req.body?.extension_version, 40) || '1.0.0';

      const result = isDirectusConfigured()
        ? await directusIngestExtensionBatch({
            tokenHash,
            campaignName,
            keywords,
            extensionVersion,
            leads: sanitizedLeads,
          })
        : sandboxIngestExtensionBatch({
            tokenHash,
            campaignName,
            keywords,
            extensionVersion,
            leads: sanitizedLeads,
          });

      const { ownerId: syncedOwnerId, ...publicSyncResult } = result;
      if (syncedOwnerId) {
        invalidateOwnerLeadsCache(syncedOwnerId);
      }

      res.status(200).json({
        ok: true,
        ...publicSyncResult,
      });
    } catch (err) {
      sendError(res, err, 'Failed to sync extension batch.');
    }
  });

  const httpServer = http.createServer(app);
  let viteServer: { close: () => Promise<void> } | null = null;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        watch: disableHmr ? null : {},
      },
      appType: 'spa',
    });
    viteServer = vite;
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  const portArgIndex = process.argv.indexOf('--port');
  const cliPort =
    portArgIndex !== -1 && process.argv[portArgIndex + 1]
      ? Number(process.argv[portArgIndex + 1])
      : NaN;
  const hostArgIndex = process.argv.indexOf('--host');
  const cliHost =
    hostArgIndex !== -1 && process.argv[hostArgIndex + 1]
      ? process.argv[hostArgIndex + 1]
      : '';

  const PORT =
    (Number.isFinite(cliPort) && cliPort > 0 ? cliPort : Number(process.env.PORT)) || 3000;
  const HOST = cliHost || '0.0.0.0';

  httpServer.listen(PORT, HOST, () => {
    console.log(`MapLead Cloud server listening on http://${HOST}:${PORT}`);
  });

  const shutdown = () => {
    httpServer.close(() => {
      Promise.resolve(viteServer?.close()).finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

createServer().catch((err) => {
  console.error('Failed to start MapLead Cloud server:', err);
  process.exit(1);
});
