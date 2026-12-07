import crypto from 'crypto';
import type {
  AccountUsageSummary,
  CloudUser,
  ExtensionEntitlements,
  ExtensionTokenRecord,
  LeadRecord,
  LeadStatus,
  SavedSegmentFilters,
  SavedSegmentRecord,
  ScrapeCampaign,
  SyncLogRecord,
} from '../src/types.ts';
import {
  findDuplicateLeadClusters,
  getLeadDedupeKeys,
  mergeLeadDataNonDestructive,
} from '../src/lib/leadIntelligence.ts';
import {
  buildAccountUsageSummary,
  createQuotaError,
  getMonthWindow,
} from './plans.ts';

interface StoredUser extends CloudUser {
  passwordHash: string;
  passwordSalt: string;
}

interface StoredToken extends ExtensionTokenRecord {
  token_hash: string;
}

const usersById = new Map<string, StoredUser>();
const usersByEmail = new Map<string, StoredUser>();
const sessions = new Map<string, { userId: string; expiresAt: number }>();

const campaigns: ScrapeCampaign[] = [];
const leads: LeadRecord[] = [];
const extensionTokens: StoredToken[] = [];
const syncLogs: SyncLogRecord[] = [];
const savedSegments: SavedSegmentRecord[] = [];

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password: string, salt: string, expectedHex: string): boolean {
  const actual = Buffer.from(hashPassword(password, salt), 'hex');
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function seedWorkspaceForUser(userId: string) {
  const now = new Date();
  const camp1Id = crypto.randomUUID();
  const camp2Id = crypto.randomUUID();

  campaigns.unshift(
    {
      id: camp2Id,
      owner_id: userId,
      name: 'Hair Salons in Rome',
      keywords: ['Hair salons in Rome'],
      source: 'chrome_extension',
      total_leads: 2,
      enriched_count: 2,
      status: 'active',
      date_created: new Date(now.getTime() - 1000 * 60 * 90).toISOString(),
    },
    {
      id: camp1Id,
      owner_id: userId,
      name: 'Dentists in Milan',
      keywords: ['Dentists in Milan', 'Dental implants Milan'],
      source: 'chrome_extension',
      total_leads: 3,
      enriched_count: 2,
      status: 'completed',
      date_created: new Date(now.getTime() - 1000 * 60 * 60 * 18).toISOString(),
    }
  );

  const sampleLeads: LeadRecord[] = [
    {
      id: crypto.randomUUID(),
      owner_id: userId,
      campaign_id: camp1Id,
      business_name: 'Studio Dentistico Brera Milano',
      category: 'Dental clinic',
      phone: '+39 02 8901 4420',
      website: 'https://studiodentisticobrera.it',
      website_host: 'studiodentisticobrera.it',
      address: 'Via Solferino 18, 20121 Milano MI, Italy',
      city: 'Milano',
      country: 'Italy',
      google_maps_url: 'https://www.google.com/maps/place/Studio+Dentistico+Brera',
      maps_url_key: 'https://www.google.com/maps/place/Studio+Dentistico+Brera',
      rating: 4.9,
      reviews_count: 214,
      opening_hours: 'Mon-Fri 09:00-19:00; Sat 09:30-13:30',
      description: 'Modern aesthetic dentistry and implantology studio in central Milan.',
      keyword: 'Dentists in Milan',
      website_page_title: 'Studio Dentistico Brera | Implantologia e Estetica Milano',
      website_description: 'Specialized dental clinic offering invisalign, implants, and preventive care in Brera.',
      contact_page_url: 'https://studiodentisticobrera.it/contatti',
      has_contact_form: true,
      emails: ['info@studiodentisticobrera.it', 'appointments@studiodentisticobrera.it'],
      primary_email: 'info@studiodentisticobrera.it',
      social_links: [
        'https://instagram.com/studiodentisticobrera',
        'https://linkedin.com/company/studio-dentistico-brera',
        'https://facebook.com/studiodentisticobrera',
      ],
      instagram_url: 'https://instagram.com/studiodentisticobrera',
      linkedin_url: 'https://linkedin.com/company/studio-dentistico-brera',
      facebook_url: 'https://facebook.com/studiodentisticobrera',
      youtube_url: '',
      tiktok_url: '',
      twitter_url: '',
      website_status: 'complete',
      website_error: '',
      website_checked_at: new Date(now.getTime() - 1000 * 60 * 60 * 16).toISOString(),
      lead_status: 'qualified',
      tags: ['High Rating', 'Verified Email'],
      notes: 'Active Instagram presence and two public emails extracted from homepage.',
      scraped_at: new Date(now.getTime() - 1000 * 60 * 60 * 17).toISOString(),
      date_created: new Date(now.getTime() - 1000 * 60 * 60 * 17).toISOString(),
    },
    {
      id: crypto.randomUUID(),
      owner_id: userId,
      campaign_id: camp1Id,
      business_name: 'Clinica Sorriso Porta Nuova',
      category: 'Cosmetic dentist',
      phone: '+39 02 6578 9012',
      website: 'https://clinicasorrisomilano.com',
      website_host: 'clinicasorrisomilano.com',
      address: 'Corso Como 11, 20154 Milano MI, Italy',
      city: 'Milano',
      country: 'Italy',
      google_maps_url: 'https://www.google.com/maps/place/Clinica+Sorriso+Porta+Nuova',
      maps_url_key: 'https://www.google.com/maps/place/Clinica+Sorriso+Porta+Nuova',
      rating: 4.7,
      reviews_count: 128,
      opening_hours: 'Mon-Sat 08:30-20:00',
      description: 'Digital orthodontics and smile design center.',
      keyword: 'Dental implants Milan',
      website_page_title: 'Clinica Sorriso Milano — Ortodonzia Digitale',
      website_description: 'Full-service cosmetic dentistry clinic located near Porta Nuova.',
      contact_page_url: 'https://clinicasorrisomilano.com/contact-us',
      has_contact_form: true,
      emails: ['hello@clinicasorrisomilano.com'],
      primary_email: 'hello@clinicasorrisomilano.com',
      social_links: [
        'https://instagram.com/clinicasorrisomilano',
        'https://youtube.com/@clinicasorrisomilano',
        'https://tiktok.com/@clinicasorrisomilano',
      ],
      instagram_url: 'https://instagram.com/clinicasorrisomilano',
      linkedin_url: '',
      facebook_url: '',
      youtube_url: 'https://youtube.com/@clinicasorrisomilano',
      tiktok_url: 'https://tiktok.com/@clinicasorrisomilano',
      twitter_url: '',
      website_status: 'complete',
      website_error: '',
      website_checked_at: new Date(now.getTime() - 1000 * 60 * 60 * 15).toISOString(),
      lead_status: 'contacted',
      tags: ['TikTok Active'],
      notes: 'Sent intro outreach email regarding local SEO and review automation.',
      scraped_at: new Date(now.getTime() - 1000 * 60 * 60 * 16).toISOString(),
      date_created: new Date(now.getTime() - 1000 * 60 * 60 * 16).toISOString(),
    },
    {
      id: crypto.randomUUID(),
      owner_id: userId,
      campaign_id: camp1Id,
      business_name: 'Ambulatorio Odontoiatrico Navigli',
      category: 'Dentist',
      phone: '+39 02 8321 4455',
      website: '',
      website_host: '',
      address: 'Alzaia Naviglio Grande 44, 20144 Milano MI, Italy',
      city: 'Milano',
      country: 'Italy',
      google_maps_url: 'https://www.google.com/maps/place/Ambulatorio+Navigli',
      maps_url_key: 'https://www.google.com/maps/place/Ambulatorio+Navigli',
      rating: 4.5,
      reviews_count: 46,
      opening_hours: 'Mon-Fri 09:00-18:30',
      description: 'Neighborhood family dental practice.',
      keyword: 'Dentists in Milan',
      website_page_title: '',
      website_description: '',
      contact_page_url: '',
      has_contact_form: false,
      emails: [],
      primary_email: '',
      social_links: [],
      instagram_url: '',
      linkedin_url: '',
      facebook_url: '',
      youtube_url: '',
      tiktok_url: '',
      twitter_url: '',
      website_status: 'no_website',
      website_error: '',
      website_checked_at: null,
      lead_status: 'new',
      tags: ['No Website'],
      notes: 'No website listed on Google Maps — strong prospect for web design outreach.',
      scraped_at: new Date(now.getTime() - 1000 * 60 * 60 * 15).toISOString(),
      date_created: new Date(now.getTime() - 1000 * 60 * 60 * 15).toISOString(),
    },
    {
      id: crypto.randomUUID(),
      owner_id: userId,
      campaign_id: camp2Id,
      business_name: 'Atelier Capelli Trastevere',
      category: 'Hair salon',
      phone: '+39 06 5812 3309',
      website: 'https://ateliercapelliroma.it',
      website_host: 'ateliercapelliroma.it',
      address: 'Via della Lungaretta 72, 00153 Roma RM, Italy',
      city: 'Roma',
      country: 'Italy',
      google_maps_url: 'https://www.google.com/maps/place/Atelier+Capelli+Trastevere',
      maps_url_key: 'https://www.google.com/maps/place/Atelier+Capelli+Trastevere',
      rating: 4.8,
      reviews_count: 312,
      opening_hours: 'Tue-Sat 09:30-19:30',
      description: 'Organic color specialists and editorial hair styling in Trastevere.',
      keyword: 'Hair salons in Rome',
      website_page_title: 'Atelier Capelli Roma — Parrucchiere Trastevere',
      website_description: 'Boutique hair salon specializing in balayage and botanical treatments.',
      contact_page_url: 'https://ateliercapelliroma.it/contatti',
      has_contact_form: true,
      emails: ['booking@ateliercapelliroma.it', 'press@ateliercapelliroma.it'],
      primary_email: 'booking@ateliercapelliroma.it',
      social_links: [
        'https://instagram.com/ateliercapelliroma',
        'https://tiktok.com/@ateliercapelliroma',
        'https://facebook.com/ateliercapelliroma',
      ],
      instagram_url: 'https://instagram.com/ateliercapelliroma',
      linkedin_url: '',
      facebook_url: 'https://facebook.com/ateliercapelliroma',
      youtube_url: '',
      tiktok_url: 'https://tiktok.com/@ateliercapelliroma',
      twitter_url: '',
      website_status: 'complete',
      website_error: '',
      website_checked_at: new Date(now.getTime() - 1000 * 60 * 70).toISOString(),
      lead_status: 'replied',
      tags: ['Warm Reply'],
      notes: 'Owner replied asking for monthly pricing details.',
      scraped_at: new Date(now.getTime() - 1000 * 60 * 75).toISOString(),
      date_created: new Date(now.getTime() - 1000 * 60 * 75).toISOString(),
    },
    {
      id: crypto.randomUUID(),
      owner_id: userId,
      campaign_id: camp2Id,
      business_name: 'Salone Prati Hair & Spa',
      category: 'Beauty salon',
      phone: '+39 06 3211 9840',
      website: 'https://saloneprati.com',
      website_host: 'saloneprati.com',
      address: 'Via Cola di Rienzo 190, 00192 Roma RM, Italy',
      city: 'Roma',
      country: 'Italy',
      google_maps_url: 'https://www.google.com/maps/place/Salone+Prati+Hair+Spa',
      maps_url_key: 'https://www.google.com/maps/place/Salone+Prati+Hair+Spa',
      rating: 4.6,
      reviews_count: 89,
      opening_hours: 'Tue-Sat 10:00-20:00',
      description: 'Luxury hair salon and scalp spa in the Prati district.',
      keyword: 'Hair salons in Rome',
      website_page_title: 'Salone Prati | Hair & Head Spa Roma',
      website_description: 'Premium scalp care, cutting, and styling in Rome.',
      contact_page_url: 'https://saloneprati.com/contact',
      has_contact_form: false,
      emails: ['concierge@saloneprati.com'],
      primary_email: 'concierge@saloneprati.com',
      social_links: [
        'https://instagram.com/saloneprati',
        'https://x.com/saloneprati',
      ],
      instagram_url: 'https://instagram.com/saloneprati',
      linkedin_url: '',
      facebook_url: '',
      youtube_url: '',
      tiktok_url: '',
      twitter_url: 'https://x.com/saloneprati',
      website_status: 'complete',
      website_error: '',
      website_checked_at: new Date(now.getTime() - 1000 * 60 * 40).toISOString(),
      lead_status: 'new',
      tags: ['Prati'],
      notes: '',
      scraped_at: new Date(now.getTime() - 1000 * 60 * 45).toISOString(),
      date_created: new Date(now.getTime() - 1000 * 60 * 45).toISOString(),
    },
  ];

  leads.unshift(...sampleLeads);

  savedSegments.unshift(
    {
      id: crypto.randomUUID(),
      owner_id: userId,
      name: 'Web Design Prospects (No Website)',
      filters: { signal: 'no_website', sortBy: 'score_desc' },
      date_created: now.toISOString(),
    },
    {
      id: crypto.randomUUID(),
      owner_id: userId,
      name: 'Email-Ready Top Prospects',
      filters: { hasEmail: true, ratingFilter: '4.5_plus', sortBy: 'score_desc' },
      date_created: now.toISOString(),
    }
  );
}

export function sandboxRegister(params: {
  email: string;
  password: string;
  first_name: string;
  last_name: string;
}): { accessToken: string; user: CloudUser } {
  const email = params.email.trim().toLowerCase();
  if (usersByEmail.has(email)) {
    const err = new Error('An account with this email already exists.') as Error & {
      status?: number;
    };
    err.status = 409;
    throw err;
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = hashPassword(params.password, salt);
  const user: StoredUser = {
    id: crypto.randomUUID(),
    email,
    first_name: params.first_name.trim(),
    last_name: params.last_name.trim(),
    plan: 'free',
    passwordHash,
    passwordSalt: salt,
  };

  usersById.set(user.id, user);
  usersByEmail.set(email, user);
  seedWorkspaceForUser(user.id);

  const accessToken = crypto.randomBytes(32).toString('base64url');
  sessions.set(accessToken, {
    userId: user.id,
    expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 7,
  });

  return {
    accessToken,
    user: {
      id: user.id,
      email: user.email,
      first_name: user.first_name,
      last_name: user.last_name,
      plan: user.plan,
    },
  };
}

export function sandboxLogin(
  emailInput: string,
  password: string
): { accessToken: string; user: CloudUser } {
  const email = emailInput.trim().toLowerCase();
  const user = usersByEmail.get(email);
  if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
    const err = new Error('Invalid email or password.') as Error & { status?: number };
    err.status = 401;
    throw err;
  }

  const accessToken = crypto.randomBytes(32).toString('base64url');
  sessions.set(accessToken, {
    userId: user.id,
    expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 7,
  });

  return {
    accessToken,
    user: {
      id: user.id,
      email: user.email,
      first_name: user.first_name,
      last_name: user.last_name,
      plan: user.plan,
    },
  };
}

export function sandboxGetMe(accessToken: string): CloudUser | null {
  const session = sessions.get(accessToken);
  if (!session || session.expiresAt < Date.now()) {
    sessions.delete(accessToken);
    return null;
  }
  const user = usersById.get(session.userId);
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    first_name: user.first_name,
    last_name: user.last_name,
    plan: user.plan,
  };
}

export function sandboxLogout(accessToken: string): void {
  sessions.delete(accessToken);
}

export function sandboxListCampaigns(ownerId: string): ScrapeCampaign[] {
  return campaigns.filter((c) => c.owner_id === ownerId);
}

export function sandboxCreateCampaign(
  ownerId: string,
  input: {
    name: string;
    keywords: string[];
    source?: 'chrome_extension' | 'manual' | 'csv_import';
  }
): ScrapeCampaign {
  const record: ScrapeCampaign = {
    id: crypto.randomUUID(),
    owner_id: ownerId,
    name: input.name,
    keywords: input.keywords,
    source: input.source || 'manual',
    total_leads: 0,
    enriched_count: 0,
    status: 'active',
    date_created: new Date().toISOString(),
  };
  campaigns.unshift(record);
  return record;
}

export function sandboxDeleteCampaign(
  ownerId: string,
  campaignId: string,
  options?: { deleteLeads?: boolean }
): { deleted: boolean; deletedLeadsCount: number; detachedLeadsCount: number } {
  const idx = campaigns.findIndex((c) => c.id === campaignId && c.owner_id === ownerId);
  if (idx === -1) {
    return { deleted: false, deletedLeadsCount: 0, detachedLeadsCount: 0 };
  }
  campaigns.splice(idx, 1);

  if (options?.deleteLeads) {
    let deletedLeadsCount = 0;
    for (let i = leads.length - 1; i >= 0; i--) {
      if (leads[i].owner_id === ownerId && leads[i].campaign_id === campaignId) {
        leads.splice(i, 1);
        deletedLeadsCount += 1;
      }
    }
    return { deleted: true, deletedLeadsCount, detachedLeadsCount: 0 };
  }

  let detachedLeadsCount = 0;
  for (const lead of leads) {
    if (lead.owner_id === ownerId && lead.campaign_id === campaignId) {
      lead.campaign_id = null;
      detachedLeadsCount += 1;
    }
  }
  return { deleted: true, deletedLeadsCount: 0, detachedLeadsCount };
}

export function sandboxListLeads(ownerId: string, campaignId?: string): LeadRecord[] {
  return leads.filter(
    (l) => l.owner_id === ownerId && (!campaignId || l.campaign_id === campaignId)
  );
}

export function sandboxCreateLead(
  ownerId: string,
  leadData: Omit<LeadRecord, 'id' | 'owner_id' | 'date_created' | 'date_updated'>
): LeadRecord {
  const record: LeadRecord = {
    ...leadData,
    id: crypto.randomUUID(),
    owner_id: ownerId,
    date_created: new Date().toISOString(),
  };
  leads.unshift(record);

  if (record.campaign_id) {
    const camp = campaigns.find(
      (c) => c.id === record.campaign_id && c.owner_id === ownerId
    );
    if (camp) {
      camp.total_leads += 1;
      if (record.primary_email || record.social_links.length > 0 || record.contact_page_url) {
        camp.enriched_count += 1;
      }
    }
  }

  return record;
}

export function sandboxUpdateLead(
  ownerId: string,
  leadId: string,
  patch: { lead_status?: LeadStatus; notes?: string; tags?: string[] }
): LeadRecord | null {
  const lead = leads.find((l) => l.id === leadId && l.owner_id === ownerId);
  if (!lead) return null;
  if (patch.lead_status) lead.lead_status = patch.lead_status;
  if (patch.notes !== undefined) lead.notes = patch.notes;
  if (patch.tags !== undefined) lead.tags = patch.tags;
  lead.date_updated = new Date().toISOString();
  return lead;
}

export function sandboxDeleteLead(ownerId: string, leadId: string): boolean {
  const idx = leads.findIndex((l) => l.id === leadId && l.owner_id === ownerId);
  if (idx === -1) return false;
  const removed = leads[idx];
  leads.splice(idx, 1);
  if (removed.campaign_id) {
    const camp = campaigns.find(
      (c) => c.id === removed.campaign_id && c.owner_id === ownerId
    );
    if (camp && camp.total_leads > 0) {
      camp.total_leads -= 1;
    }
  }
  return true;
}

export function sandboxBulkUpdateLeads(
  ownerId: string,
  leadIds: string[],
  patch: { lead_status?: LeadStatus; add_tag?: string; remove_tag?: string }
): LeadRecord[] {
  const idSet = new Set(leadIds);
  const updated: LeadRecord[] = [];
  const nowIso = new Date().toISOString();

  for (const lead of leads) {
    if (lead.owner_id !== ownerId || !idSet.has(lead.id)) continue;
    if (patch.lead_status) {
      lead.lead_status = patch.lead_status;
    }
    if (patch.add_tag) {
      const current = Array.isArray(lead.tags) ? lead.tags : [];
      const exists = current.some((t) => t.toLowerCase() === patch.add_tag!.toLowerCase());
      if (!exists) {
        lead.tags = [...current, patch.add_tag].slice(0, 15);
      }
    }
    if (patch.remove_tag) {
      const target = patch.remove_tag.toLowerCase();
      lead.tags = (Array.isArray(lead.tags) ? lead.tags : []).filter(
        (t) => t.toLowerCase() !== target
      );
    }
    lead.date_updated = nowIso;
    updated.push(lead);
  }
  return updated;
}

export function sandboxBulkDeleteLeads(ownerId: string, leadIds: string[]): number {
  const idSet = new Set(leadIds);
  let removed = 0;
  for (let i = leads.length - 1; i >= 0; i--) {
    const item = leads[i];
    if (item.owner_id === ownerId && idSet.has(item.id)) {
      leads.splice(i, 1);
      removed += 1;
      if (item.campaign_id) {
        const camp = campaigns.find(
          (c) => c.id === item.campaign_id && c.owner_id === ownerId
        );
        if (camp && camp.total_leads > 0) {
          camp.total_leads -= 1;
        }
      }
    }
  }
  return removed;
}

export function sandboxDeduplicateLeads(ownerId: string): {
  mergedGroups: number;
  removedCount: number;
  remainingCount: number;
} {
  const ownerLeads = leads.filter((l) => l.owner_id === ownerId);
  const clusters = findDuplicateLeadClusters(ownerLeads);
  const idsToDelete = new Set<string>();
  const nowIso = new Date().toISOString();

  for (const cluster of clusters) {
    const primary = cluster[0];
    for (let i = 1; i < cluster.length; i++) {
      const dup = cluster[i];
      const merged = mergeLeadDataNonDestructive(primary, dup, {
        preserveCampaignId: true,
        mergeCrmFields: true,
      });
      Object.assign(primary, merged, { date_updated: nowIso });
      idsToDelete.add(dup.id);
    }
  }

  let removedCount = 0;
  for (let i = leads.length - 1; i >= 0; i--) {
    if (leads[i].owner_id === ownerId && idsToDelete.has(leads[i].id)) {
      leads.splice(i, 1);
      removedCount += 1;
    }
  }

  // Recompute campaign counts accurately
  for (const camp of campaigns) {
    if (camp.owner_id !== ownerId) continue;
    const campLeads = leads.filter((l) => l.owner_id === ownerId && l.campaign_id === camp.id);
    camp.total_leads = campLeads.length;
    camp.enriched_count = campLeads.filter(
      (l) => Boolean(l.primary_email || l.social_links.length > 0)
    ).length;
  }

  const remainingCount = leads.filter((l) => l.owner_id === ownerId).length;
  return {
    mergedGroups: clusters.length,
    removedCount,
    remainingCount,
  };
}

export function sandboxListSegments(ownerId: string): SavedSegmentRecord[] {
  return savedSegments.filter((s) => s.owner_id === ownerId);
}

export function sandboxCreateSegment(
  ownerId: string,
  input: { name: string; filters: SavedSegmentFilters }
): SavedSegmentRecord {
  const record: SavedSegmentRecord = {
    id: crypto.randomUUID(),
    owner_id: ownerId,
    name: input.name,
    filters: input.filters,
    date_created: new Date().toISOString(),
  };
  savedSegments.unshift(record);
  return record;
}

export function sandboxDeleteSegment(ownerId: string, segmentId: string): boolean {
  const idx = savedSegments.findIndex((s) => s.id === segmentId && s.owner_id === ownerId);
  if (idx === -1) return false;
  savedSegments.splice(idx, 1);
  return true;
}

export function sandboxListTokens(ownerId: string): ExtensionTokenRecord[] {
  return extensionTokens
    .filter((t) => t.owner_id === ownerId)
    .map(({ token_hash: _hidden, ...rest }) => rest);
}

export function sandboxCreateToken(
  ownerId: string,
  input: { label: string; token_prefix: string; token_hash: string }
): ExtensionTokenRecord {
  const stored: StoredToken = {
    id: crypto.randomUUID(),
    owner_id: ownerId,
    label: input.label,
    token_prefix: input.token_prefix,
    token_hash: input.token_hash,
    is_active: true,
    last_used_at: null,
    total_synced: 0,
    date_created: new Date().toISOString(),
  };
  extensionTokens.unshift(stored);
  const { token_hash: _hidden, ...publicToken } = stored;
  return publicToken;
}

export function sandboxRevokeToken(ownerId: string, tokenId: string): boolean {
  const idx = extensionTokens.findIndex(
    (t) => t.id === tokenId && t.owner_id === ownerId
  );
  if (idx === -1) return false;
  extensionTokens.splice(idx, 1);
  return true;
}

export function sandboxListSyncLogs(ownerId: string): SyncLogRecord[] {
  return syncLogs.filter((s) => s.owner_id === ownerId).slice(0, 25);
}

export function sandboxGetAccountUsage(ownerId: string): AccountUsageSummary {
  const user = usersById.get(ownerId);
  const { startMs } = getMonthWindow();
  const ownerLeads = leads.filter((l) => l.owner_id === ownerId);
  const leadsThisMonth = ownerLeads.filter((l) => {
    const ts = Date.parse(l.date_created || l.scraped_at || '');
    return !Number.isNaN(ts) && ts >= startMs;
  }).length;

  const campaignsCount = campaigns.filter((c) => c.owner_id === ownerId).length;
  const activeTokens = extensionTokens.filter(
    (t) => t.owner_id === ownerId && t.is_active
  ).length;
  const savedViewsCount = savedSegments.filter((s) => s.owner_id === ownerId).length;

  return buildAccountUsageSummary({
    plan: user?.plan ?? 'free',
    leadsThisMonth,
    totalLeads: ownerLeads.length,
    campaignsCount,
    activeTokens,
    savedViewsCount,
  });
}

export function sandboxGetExtensionEntitlements(tokenHash: string): ExtensionEntitlements {
  const tokenRecord = extensionTokens.find(
    (t) => t.token_hash === tokenHash && t.is_active
  );
  if (!tokenRecord) {
    const err = new Error('Invalid or revoked extension sync token.') as Error & {
      status?: number;
    };
    err.status = 401;
    throw err;
  }

  const usage = sandboxGetAccountUsage(tokenRecord.owner_id);
  const canCollect = usage.remaining_leads_this_month > 0;
  return {
    ok: true,
    plan: usage.plan,
    plan_label: usage.plan_label,
    limits: usage.limits,
    leads_this_month: usage.leads_this_month,
    remaining_leads_this_month: usage.remaining_leads_this_month,
    active_tokens: usage.active_tokens,
    can_collect: canCollect,
    month_resets_at: usage.month_resets_at,
    message: canCollect
      ? undefined
      : `Monthly limit reached (${usage.leads_this_month}/${usage.limits.monthlyLeads} leads on ${usage.plan_label} plan).`,
  };
}

export function sandboxIngestExtensionBatch(params: {
  tokenHash: string;
  campaignName: string;
  keywords: string[];
  extensionVersion: string;
  leads: Array<
    Omit<
      LeadRecord,
      'id' | 'owner_id' | 'campaign_id' | 'lead_status' | 'tags' | 'notes' | 'date_created' | 'date_updated'
    >
  >;
}) {
  const tokenRecord = extensionTokens.find(
    (t) => t.token_hash === params.tokenHash && t.is_active
  );
  if (!tokenRecord) {
    const err = new Error('Invalid or revoked extension sync token.') as Error & {
      status?: number;
    };
    err.status = 401;
    throw err;
  }

  const ownerId = tokenRecord.owner_id;
  const usageBefore = sandboxGetAccountUsage(ownerId);
  const remainingMonthlyQuota = usageBefore.remaining_leads_this_month;

  let campaign = campaigns.find(
    (c) => c.owner_id === ownerId && c.name === params.campaignName
  );
  if (!campaign) {
    if (usageBefore.campaigns_count >= usageBefore.limits.maxCampaigns) {
      throw createQuotaError(
        `Campaign limit reached (${usageBefore.campaigns_count}/${usageBefore.limits.maxCampaigns} on ${usageBefore.plan_label} plan). Delete an old campaign or upgrade in MegaLead Cloud.`,
        402
      );
    }
    campaign = sandboxCreateCampaign(ownerId, {
      name: params.campaignName,
      keywords: params.keywords,
      source: 'chrome_extension',
    });
  } else if (params.keywords.length > 0) {
    campaign.keywords = Array.from(new Set([...campaign.keywords, ...params.keywords]));
  }

  let insertedCount = 0;
  let updatedCount = 0;
  let quotaSkippedCount = 0;

  for (const item of params.leads) {
    const incomingKeys = new Set(getLeadDedupeKeys(item));
    const existing = leads.find((l) => {
      if (l.owner_id !== ownerId) return false;
      const existingKeys = getLeadDedupeKeys(l);
      return existingKeys.some((k) => incomingKeys.has(k));
    });

    if (existing) {
      const merged = mergeLeadDataNonDestructive(existing, item, {
        preserveCampaignId: true,
        mergeCrmFields: false,
      });
      Object.assign(existing, merged, {
        date_updated: new Date().toISOString(),
      });
      updatedCount += 1;
    } else {
      if (insertedCount >= remainingMonthlyQuota) {
        quotaSkippedCount += 1;
        continue;
      }
      sandboxCreateLead(ownerId, {
        ...item,
        campaign_id: campaign.id,
        lead_status: 'new',
        tags: [],
        notes: '',
      });
      insertedCount += 1;
    }
  }

  if (insertedCount === 0 && updatedCount === 0 && quotaSkippedCount > 0) {
    throw createQuotaError(
      `Monthly lead quota reached (${usageBefore.leads_this_month}/${usageBefore.limits.monthlyLeads} leads on ${usageBefore.plan_label} plan). Upgrade your plan in MegaLead Cloud to sync more leads.`,
      402
    );
  }

  tokenRecord.last_used_at = new Date().toISOString();
  tokenRecord.total_synced += insertedCount + updatedCount;

  syncLogs.unshift({
    id: crypto.randomUUID(),
    owner_id: ownerId,
    campaign_id: campaign.id,
    token_id: tokenRecord.id,
    received_count: params.leads.length,
    inserted_count: insertedCount,
    updated_count: updatedCount,
    extension_version: params.extensionVersion,
    date_created: new Date().toISOString(),
  });

  return {
    ownerId,
    campaignId: campaign.id,
    receivedCount: params.leads.length,
    insertedCount,
    updatedCount,
    quotaSkippedCount,
    usage: sandboxGetAccountUsage(ownerId),
  };
}
