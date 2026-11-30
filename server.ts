import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  CloudUser,
  ExtensionSyncLeadInput,
  LeadStatus,
  WebsiteEnrichmentEntry,
} from './src/types.ts';
import {
  checkDirectusHealth,
  directusCreateCampaign,
  directusCreateLead,
  directusCreateToken,
  directusDeleteCampaign,
  directusDeleteLead,
  directusGetMe,
  directusIngestExtensionBatch,
  directusListCampaigns,
  directusListLeads,
  directusListSyncLogs,
  directusListTokens,
  directusLogin,
  directusRegister,
  directusRevokeToken,
  directusUpdateLead,
  isDirectusConfigured,
} from './server/directusClient.ts';
import {
  sandboxCreateCampaign,
  sandboxCreateLead,
  sandboxCreateToken,
  sandboxDeleteCampaign,
  sandboxDeleteLead,
  sandboxGetMe,
  sandboxIngestExtensionBatch,
  sandboxListCampaigns,
  sandboxListLeads,
  sandboxListSyncLogs,
  sandboxListTokens,
  sandboxLogin,
  sandboxLogout,
  sandboxRegister,
  sandboxRevokeToken,
  sandboxUpdateLead,
} from './server/sandboxStore.ts';
import {
  ALLOWED_LEAD_STATUSES,
  generateExtensionToken,
  hashToken,
  isValidId,
  sanitizeLeadInput,
  sanitizeString,
} from './server/validation.ts';
import { buildExtensionZip } from './server/zipExtension.ts';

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

function getAllowedExtensionOrigin(origin: string | undefined): string | null {
  if (!origin) return null;
  const configured = (process.env.EXTENSION_ALLOWED_ORIGINS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  if (configured.length > 0) {
    return configured.includes(origin) ? origin : null;
  }

  if (/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) {
    return origin;
  }
  return null;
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

const extensionAuthRateBuckets = new Map<string, number[]>();

function isExtensionAuthRateLimited(req: Request): boolean {
  const forwardedFor =
    typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0].trim()
      : '';
  const key = forwardedFor || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const recent = (extensionAuthRateBuckets.get(key) || []).filter(
    (ts) => now - ts < windowMs
  );
  if (recent.length >= 20) {
    extensionAuthRateBuckets.set(key, recent);
    return true;
  }
  recent.push(now);
  extensionAuthRateBuckets.set(key, recent);
  return false;
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Please sign in to access this workspace.' });
    return;
  }

  try {
    if (isDirectusConfigured()) {
      const user = await directusGetMe(token);
      req.authUser = user;
      req.authToken = token;
      next();
      return;
    }

    const user = sandboxGetMe(token);
    if (!user) {
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }
    req.authUser = user;
    req.authToken = token;
    next();
  } catch {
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

  // Download pre-configured Chrome extension (.zip) automatically linked to the signed-in user
  app.get('/api/extension/download', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const extDir = path.resolve(__dirname, 'chrome-extension');
      const owner = req.authUser!;
      const appOrigin = resolvePublicAppOrigin(req);

      // Automatically mint a personal revocable sync token for this downloaded copy
      const { rawToken, tokenPrefix, tokenHash } = generateExtensionToken();
      const dateStamp = new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date());
      const tokenLabel = `Chrome Extension (${dateStamp})`;

      if (isDirectusConfigured()) {
        await directusCreateToken(owner.id, req.authToken!, {
          label: tokenLabel,
          token_prefix: tokenPrefix,
          token_hash: tokenHash,
        });
      } else {
        sandboxCreateToken(owner.id, {
          label: tokenLabel,
          token_prefix: tokenPrefix,
          token_hash: tokenHash,
        });
      }

      const overrides: Record<string, string> = {};

      // Bake the deployed domain into manifest host_permissions & bridge content_script in memory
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

      // Inject private, non-web-accessible cloud-config.json purely in memory
      const fullName = [owner.first_name, owner.last_name].filter(Boolean).join(' ').trim();
      overrides['cloud-config.json'] = JSON.stringify(
        {
          configId: crypto.randomBytes(12).toString('hex'),
          apiBaseUrl: appOrigin || '',
          syncToken: rawToken,
          userEmail: owner.email,
          userName: fullName,
        },
        null,
        2
      );

      const zipBuffer = buildExtensionZip(extDir, 'maplead-chrome-extension', overrides);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="maplead-chrome-extension.zip"'
      );
      res.setHeader('Cache-Control', 'no-store');
      res.send(zipBuffer);
    } catch (err) {
      sendError(res, err, 'Could not package Chrome extension.');
    }
  });

  // Auth routes
  app.post('/api/auth/register', async (req, res) => {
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

      res.status(201).json(result);
    } catch (err) {
      sendError(res, err, 'Could not create account.');
    }
  });

  app.post('/api/auth/login', async (req, res) => {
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

      res.json(result);
    } catch (err) {
      sendError(res, err, 'Invalid email or password.');
    }
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (!isDirectusConfigured() && req.authToken) {
      sandboxLogout(req.authToken);
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.authUser });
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
    try {
      const campaignId = req.params.id;
      if (!isValidId(campaignId)) {
        res.status(400).json({ error: 'Invalid campaign ID.' });
        return;
      }

      const ownerId = req.authUser!.id;
      if (isDirectusConfigured()) {
        await directusDeleteCampaign(ownerId, req.authToken!, campaignId);
      } else {
        const deleted = sandboxDeleteCampaign(ownerId, campaignId);
        if (!deleted) {
          res.status(404).json({ error: 'Campaign not found.' });
          return;
        }
      }
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 'Failed to delete campaign.');
    }
  });

  // Leads CRUD
  app.get('/api/leads', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const ownerId = req.authUser!.id;
      const campaignId =
        typeof req.query.campaign_id === 'string' && req.query.campaign_id !== 'all'
          ? req.query.campaign_id
          : undefined;

      const data = isDirectusConfigured()
        ? await directusListLeads(ownerId, req.authToken!, campaignId)
        : sandboxListLeads(ownerId, campaignId);

      res.json({ data });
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

      const campaignId =
        typeof req.body?.campaign_id === 'string' && isValidId(req.body.campaign_id)
          ? req.body.campaign_id
          : null;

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
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 'Failed to delete lead.');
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

  // Chrome Extension Direct Sign-In (exchanges email/password for a revocable mlk_ sync token)
  app.options('/api/extension/auth', (req, res) => {
    const allowedOrigin = getAllowedExtensionOrigin(req.headers.origin);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    res.sendStatus(204);
  });

  app.post('/api/extension/auth', async (req, res) => {
    const allowedOrigin = getAllowedExtensionOrigin(req.headers.origin);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
    }

    if (isExtensionAuthRateLimited(req)) {
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait a few minutes.' });
      return;
    }

    try {
      const email = sanitizeString(req.body?.email, 254).toLowerCase();
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const deviceLabel =
        sanitizeString(req.body?.device_label, 80) || 'Chrome Extension Sign-In';

      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const authResult = isDirectusConfigured()
        ? await directusLogin(email, password)
        : sandboxLogin(email, password);

      const { rawToken, tokenPrefix, tokenHash } = generateExtensionToken();
      if (isDirectusConfigured()) {
        await directusCreateToken(authResult.user.id, authResult.accessToken, {
          label: deviceLabel,
          token_prefix: tokenPrefix,
          token_hash: tokenHash,
        });
      } else {
        sandboxCreateToken(authResult.user.id, {
          label: deviceLabel,
          token_prefix: tokenPrefix,
          token_hash: tokenHash,
        });
      }

      res.status(200).json({
        ok: true,
        syncToken: rawToken,
        user: {
          id: authResult.user.id,
          email: authResult.user.email,
          first_name: authResult.user.first_name,
          last_name: authResult.user.last_name,
        },
      });
    } catch (err) {
      sendError(res, err, 'Invalid email or password.');
    }
  });

  // Chrome Extension Ingest Endpoint (accepts native content.js + popup.js storage shape)
  app.options('/api/extension/sync', (req, res) => {
    const allowedOrigin = getAllowedExtensionOrigin(req.headers.origin);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    res.sendStatus(204);
  });

  app.post('/api/extension/sync', async (req, res) => {
    const allowedOrigin = getAllowedExtensionOrigin(req.headers.origin);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
    }

    try {
      const rawToken = extractBearerToken(req);
      if (!rawToken || !rawToken.startsWith('mlk_')) {
        res.status(401).json({ error: 'Invalid extension sync token.' });
        return;
      }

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

      const tokenHash = hashToken(rawToken);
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

      res.status(200).json({
        ok: true,
        ...result,
      });
    } catch (err) {
      sendError(res, err, 'Failed to sync extension batch.');
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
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

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MapLead Cloud server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start MapLead Cloud server:', err);
  process.exit(1);
});
