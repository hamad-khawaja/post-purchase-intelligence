// ============================================================================
// Core Types for Post-Purchase Intelligence Platform
// ============================================================================

// --- User & Profile ---

export interface User {
  id: string;
  externalId: string;           // ID from the integrating platform
  email?: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface UserProfile {
  userId: string;
  purchaseHistory: Purchase[];
  searchHistory: SearchEvent[];
  interests: Interest[];
  suppressedCategories: SuppressedCategory[];  // Categories to NOT recommend (recently bought)
  affinityScores: AffinityScore[];
  lastUpdated: string;
}

// --- Products & Categories ---

export interface Product {
  id: string;
  externalId: string;
  name: string;
  category: string;
  subcategory?: string;
  price: number;
  tags: string[];
  metadata: Record<string, unknown>;
}

export interface ProductRelationship {
  sourceProductId: string;
  targetProductId: string;
  relationshipType: RelationshipType;
  strength: number;              // 0.0 - 1.0
  source: 'manual' | 'learned';  // manually defined or learned from data
}

export type RelationshipType =
  | 'complementary'     // TV -> wall mount, HDMI cable
  | 'accessory'         // Phone -> phone case
  | 'consumable'        // Printer -> ink cartridges
  | 'upgrade'           // iPhone 14 -> iPhone 15
  | 'bundle_companion'; // Often bought together

// --- Purchase & Search Events ---

export interface Purchase {
  id: string;
  userId: string;
  productId: string;
  productName: string;
  category: string;
  subcategory?: string;
  price: number;
  quantity: number;
  purchasedAt: string;
  source: string;               // Which integration provided this
}

export interface SearchEvent {
  id: string;
  userId: string;
  query: string;
  category?: string;
  resultClicked?: string;       // Product ID clicked from search
  timestamp: string;
  source: string;
}

// --- Interests & Affinities ---

export interface Interest {
  category: string;
  score: number;                // 0.0 - 1.0 how interested
  source: 'purchase' | 'search' | 'browse' | 'explicit' | 'inferred';
  lastUpdated: string;
}

export interface AffinityScore {
  category: string;
  score: number;                // 0.0 - 1.0
  decayRate: number;            // How fast this decays over time
  lastUpdated: string;
}

export interface SuppressedCategory {
  category: string;
  reason: 'recent_purchase' | 'user_dismissed' | 'saturation';
  suppressedAt: string;
  expiresAt: string;            // When suppression lifts
  productId?: string;           // The product that triggered suppression
}

// --- Ads & Campaigns ---

export interface Ad {
  id: string;
  campaignId: string;
  productId: string;
  title: string;
  description: string;
  imageUrl?: string;
  targetUrl: string;
  targetCategories: string[];   // Categories this ad targets
  bid: number;                  // Base bid amount
  metadata: Record<string, unknown>;
  active: boolean;
  createdAt: string;
}

export interface Campaign {
  id: string;
  name: string;
  advertiserId: string;
  budget: number;
  spent: number;
  dailyBudgetCap: number;
  startDate: string;
  endDate: string;
  targetingRules: TargetingRule[];
  active: boolean;
  createdAt: string;
}

export interface TargetingRule {
  type: 'category_interest' | 'post_purchase' | 'search_intent' | 'demographic';
  field: string;
  operator: 'eq' | 'gt' | 'lt' | 'in' | 'not_in' | 'contains';
  value: unknown;
}

// --- Ad Ranking & Delivery ---

export interface RankedAd {
  ad: Ad;
  score: number;                // Final computed score
  relevanceScore: number;       // How relevant to user profile
  complementaryScore: number;   // Score for being complementary to purchases
  recencyBoost: number;         // Boost from recent purchase signals
  bidWeight: number;            // Normalized bid contribution
  suppressionPenalty: number;   // Penalty if category is suppressed
  reason: string;               // Human-readable explanation
}

export interface AdImpression {
  id: string;
  adId: string;
  userId: string;
  score: number;
  position: number;             // Position in the ranked list
  impressionAt: string;
  clicked: boolean;
  clickedAt?: string;
  converted: boolean;
  convertedAt?: string;
}

// --- Metrics & Dashboard ---

export interface DashboardMetrics {
  totalImpressions: number;
  totalClicks: number;
  totalConversions: number;
  ctr: number;                  // Click-through rate
  conversionRate: number;
  avgRelevanceScore: number;
  suppressionRate: number;      // % of ads suppressed
  complementaryHitRate: number; // % of shown ads that were complementary
  topCategories: CategoryMetric[];
  recentPushes: AdPushEvent[];
  rankingDistribution: RankingBucket[];
}

export interface CategoryMetric {
  category: string;
  impressions: number;
  clicks: number;
  conversions: number;
  ctr: number;
  avgScore: number;
}

export interface AdPushEvent {
  adId: string;
  adTitle: string;
  userId: string;
  score: number;
  reason: string;
  pushedAt: string;
  category: string;
}

export interface RankingBucket {
  range: string;                // e.g., "0.8-1.0"
  count: number;
  percentage: number;
}

// --- Integration / Data Source ---

export interface DataSource {
  id: string;
  name: string;
  type: DataSourceType;
  baseUrl: string;
  apiKey?: string;
  headers?: Record<string, string>;
  pollIntervalMs?: number;      // For polling-based sources
  webhookSecret?: string;       // For webhook-based sources
  mappings: FieldMapping[];     // How to map external fields to internal
  active: boolean;
  lastSyncAt?: string;
  createdAt: string;
}

export type DataSourceType =
  | 'rest_api'
  | 'webhook'
  | 'shopify'
  | 'woocommerce'
  | 'custom';

export interface FieldMapping {
  externalField: string;        // e.g., "order.line_items[].name"
  internalField: string;        // e.g., "purchase.productName"
  transform?: 'lowercase' | 'uppercase' | 'trim' | 'to_number' | 'to_date';
}

// --- API Request/Response ---

export interface RecommendRequest {
  userId: string;
  context?: {
    currentPage?: string;
    deviceType?: string;
    sessionId?: string;
  };
  limit?: number;
  excludeAdIds?: string[];
}

export interface RecommendResponse {
  userId: string;
  ads: RankedAd[];
  requestId: string;
  processedAt: string;
  profileSnapshot: {
    suppressedCategories: string[];
    topInterests: string[];
    recentPurchaseCategories: string[];
  };
}

export interface IngestEventRequest {
  userId: string;
  eventType: 'purchase' | 'search' | 'browse' | 'click' | 'dismiss';
  data: Record<string, unknown>;
  source: string;
  timestamp?: string;
}
