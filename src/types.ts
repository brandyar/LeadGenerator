export type LeadStatus =
  | 'new'
  | 'qualified'
  | 'contacted'
  | 'replied'
  | 'won'
  | 'archived';

export type WebsiteScrapeStatus = 'pending' | 'complete' | 'no_website' | 'failed';

export type CampaignStatus = 'active' | 'completed' | 'archived';

export interface CloudUser {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  plan?: string;
}

export interface ScrapeCampaign {
  id: string;
  owner_id: string;
  name: string;
  keywords: string[];
  source: 'chrome_extension' | 'manual' | 'csv_import';
  total_leads: number;
  enriched_count: number;
  status: CampaignStatus;
  date_created: string;
  date_updated?: string;
}

export interface LeadRecord {
  id: string;
  owner_id: string;
  campaign_id: string | null;
  // Core Google Maps fields from content.js
  business_name: string;
  category: string;
  phone: string;
  website: string;
  website_host: string;
  address: string;
  city: string;
  country: string;
  google_maps_url: string;
  maps_url_key: string;
  rating: number | null;
  reviews_count: number | null;
  opening_hours: string;
  description: string;
  keyword: string;
  // Website homepage enrichment fields from popup.js
  website_page_title: string;
  website_description: string;
  contact_page_url?: string;
  has_contact_form?: boolean;
  emails: string[];
  primary_email: string;
  social_links: string[];
  instagram_url: string;
  linkedin_url: string;
  facebook_url: string;
  youtube_url: string;
  tiktok_url: string;
  twitter_url: string;
  website_status: WebsiteScrapeStatus;
  website_error: string;
  website_checked_at: string | null;
  // CRM & extensibility fields
  lead_status: LeadStatus;
  tags: string[];
  notes: string;
  raw_metadata?: Record<string, unknown> | null;
  scraped_at: string;
  date_created: string;
  date_updated?: string;
}

export interface ExtensionTokenRecord {
  id: string;
  owner_id: string;
  label: string;
  token_prefix: string;
  is_active: boolean;
  last_used_at: string | null;
  total_synced: number;
  date_created: string;
}

export interface SyncLogRecord {
  id: string;
  owner_id: string;
  campaign_id: string | null;
  token_id: string | null;
  received_count: number;
  inserted_count: number;
  updated_count: number;
  extension_version: string;
  date_created: string;
}

/**
 * Accepts BOTH snake_case API field names AND the exact camelCase shape
 * extracted by the Chrome extension.
 */
export interface ExtensionSyncLeadInput {
  // Name
  business_name?: string;
  name?: string;
  // Maps details
  category?: string;
  phone?: string;
  website?: string;
  address?: string;
  city?: string;
  country?: string;
  google_maps_url?: string;
  mapsUrl?: string;
  rating?: number | string | null;
  reviews_count?: number | string | null;
  reviewsCount?: number | string | null;
  opening_hours?: string;
  openingHours?: string;
  description?: string;
  keyword?: string;
  scraped_at?: string;
  scrapedAt?: string;
  // Website enrichment
  website_page_title?: string;
  websitePageTitle?: string;
  website_description?: string;
  websiteDescription?: string;
  contact_page_url?: string;
  contactPageUrl?: string;
  has_contact_form?: boolean;
  hasContactForm?: boolean;
  emails?: string[] | string;
  publicEmails?: string;
  primary_email?: string;
  social_links?: string[] | string;
  socialLinks?: string[];
  socialProfiles?: string;
  instagram_url?: string;
  linkedin_url?: string;
  facebook_url?: string;
  youtube_url?: string;
  tiktok_url?: string;
  twitter_url?: string;
  website_status?: WebsiteScrapeStatus;
  website_error?: string;
  website_checked_at?: string | null;
  websiteCheckedAt?: string | null;
  raw_metadata?: Record<string, unknown>;
}

export interface WebsiteEnrichmentEntry {
  status?: 'complete' | 'failed';
  error?: string;
  fetchedAt?: string;
  pageTitle?: string;
  metaDescription?: string;
  contactPageUrl?: string;
  hasContactForm?: boolean;
  emails?: string[];
  socialLinks?: string[];
}

export type OpportunitySignalId =
  | 'no_website'
  | 'low_reputation'
  | 'missing_socials'
  | 'verified_email'
  | 'multi_channel';

export type LeadSortKey =
  | 'newest'
  | 'score_desc'
  | 'score_asc'
  | 'rating_desc'
  | 'reviews_desc'
  | 'name_asc';

export type RatingRangeFilter = 'all' | '4.5_plus' | '4.0_plus' | 'under_4.2';

export interface SavedSegmentFilters {
  search?: string;
  campaignId?: string;
  status?: LeadStatus | 'all';
  signal?: OpportunitySignalId | 'all';
  hasEmail?: boolean;
  hasWebsite?: boolean;
  hasPhone?: boolean;
  city?: string;
  tag?: string;
  ratingFilter?: RatingRangeFilter;
  sortBy?: LeadSortKey;
}

export interface SavedSegmentRecord {
  id: string;
  owner_id: string;
  name: string;
  filters: SavedSegmentFilters;
  date_created: string;
}

export interface LeadsQueryParams {
  page?: number;
  pageSize?: number;
  campaignId?: string;
  search?: string;
  status?: LeadStatus | 'all';
  signal?: OpportunitySignalId | 'all';
  city?: string;
  tag?: string;
  ratingFilter?: RatingRangeFilter;
  hasEmail?: boolean;
  hasWebsite?: boolean;
  hasPhone?: boolean;
  sortBy?: LeadSortKey;
  includeSummary?: boolean;
  refresh?: boolean;
}

export interface LeadsPaginationMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface LeadsSummaryMeta {
  total: number;
  withEmail: number;
  emailRate: number;
  highScore: number;
  avgScore: number;
  signalCounts: Record<OpportunitySignalId, number>;
  duplicateClusterCount: number;
  duplicateExtraCount: number;
  cities: string[];
  tags: string[];
}

export interface PaginatedLeadsResponse {
  data: LeadRecord[];
  pagination: LeadsPaginationMeta;
  summary?: LeadsSummaryMeta;
}

export type PlanTier = 'free' | 'pro' | 'agency';

export interface PlanLimits {
  plan: PlanTier;
  label: string;
  monthlyLeads: number;
  maxCampaigns: number;
  maxActiveTokens: number;
  maxSavedSegments: number;
  maxExportRows: number | null;
}

export interface AccountUsageSummary {
  plan: PlanTier;
  plan_label: string;
  limits: PlanLimits;
  leads_this_month: number;
  remaining_leads_this_month: number;
  total_leads: number;
  campaigns_count: number;
  active_tokens: number;
  saved_views_count: number;
  month_resets_at: string;
  extension_origin_pinned: boolean;
}

export interface ExtensionEntitlements {
  ok: boolean;
  plan: PlanTier;
  plan_label: string;
  limits: PlanLimits;
  leads_this_month: number;
  remaining_leads_this_month: number;
  active_tokens: number;
  can_collect: boolean;
  month_resets_at: string;
  message?: string;
}
