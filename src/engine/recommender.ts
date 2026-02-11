import { getDatabase } from '../models/database';
import { UserProfiler } from './profiler';
import {
  UserProfile,
  Ad,
  RankedAd,
  RecommendRequest,
  RecommendResponse,
  SuppressedCategory,
} from '../models/types';
import { v4 as uuid } from 'uuid';

/**
 * The core recommendation engine. This is where the "intelligence" lives.
 *
 * Key principle: After a purchase, recommend COMPLEMENTARY products, not
 * similar/same-category products. Someone who just bought a TV doesn't
 * need another TV — they need a wall mount, HDMI cable, or soundbar.
 *
 * Scoring formula:
 *   finalScore = (complementaryScore * 0.35)
 *              + (relevanceScore * 0.25)
 *              + (searchIntentScore * 0.20)
 *              + (bidWeight * 0.10)
 *              + (recencyBoost * 0.10)
 *              - suppressionPenalty
 */
export class RecommendationEngine {
  private profiler: UserProfiler;

  // Scoring weights
  private readonly WEIGHT_COMPLEMENTARY = 0.35;
  private readonly WEIGHT_RELEVANCE = 0.25;
  private readonly WEIGHT_SEARCH_INTENT = 0.20;
  private readonly WEIGHT_BID = 0.10;
  private readonly WEIGHT_RECENCY = 0.10;
  private readonly SUPPRESSION_PENALTY = 0.95; // Nearly eliminates suppressed ads

  constructor(profiler?: UserProfiler) {
    this.profiler = profiler || new UserProfiler();
  }

  /**
   * Get ranked ad recommendations for a user.
   */
  recommend(request: RecommendRequest): RecommendResponse {
    const { userId, limit = 10, excludeAdIds = [] } = request;
    const requestId = uuid();

    // Build the user profile
    const profile = this.profiler.buildProfile(userId);

    // Get all active ads
    const candidateAds = this.getCandidateAds(excludeAdIds);

    // Score and rank each ad
    const rankedAds = candidateAds
      .map(ad => this.scoreAd(ad, profile))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    // Record impressions
    this.recordImpressions(rankedAds, userId);

    return {
      userId,
      ads: rankedAds,
      requestId,
      processedAt: new Date().toISOString(),
      profileSnapshot: {
        suppressedCategories: profile.suppressedCategories.map(s => s.category),
        topInterests: profile.interests
          .sort((a, b) => b.score - a.score)
          .slice(0, 5)
          .map(i => i.category),
        recentPurchaseCategories: [...new Set(
          profile.purchaseHistory.slice(0, 10).map(p => p.category)
        )],
      },
    };
  }

  /**
   * Score a single ad against a user profile.
   * This is the core scoring algorithm.
   */
  private scoreAd(ad: Ad, profile: UserProfile): RankedAd {
    const adCategories = this.parseJsonArray(ad.targetCategories);

    // 1. Complementary Score: How well does this ad complement recent purchases?
    const complementaryScore = this.computeComplementaryScore(adCategories, profile);

    // 2. Relevance Score: Does this match user interests?
    const relevanceScore = this.computeRelevanceScore(adCategories, profile);

    // 3. Search Intent Score: Does this match what the user is searching for?
    const searchIntentScore = this.computeSearchIntentScore(ad, profile);

    // 4. Bid Weight: Normalized bid contribution (higher bid = slight boost)
    const bidWeight = this.normalizeBid(ad.bid);

    // 5. Recency Boost: Boost ads for categories related to very recent activity
    const recencyBoost = this.computeRecencyBoost(adCategories, profile);

    // 6. Suppression Penalty: Heavily penalize ads for recently purchased categories
    const suppressionPenalty = this.computeSuppressionPenalty(adCategories, profile.suppressedCategories);

    // Compute weighted final score
    const rawScore =
      complementaryScore * this.WEIGHT_COMPLEMENTARY +
      relevanceScore * this.WEIGHT_RELEVANCE +
      searchIntentScore * this.WEIGHT_SEARCH_INTENT +
      bidWeight * this.WEIGHT_BID +
      recencyBoost * this.WEIGHT_RECENCY;

    // Apply suppression penalty (multiplicative, not additive)
    const score = Math.max(0, rawScore * (1 - suppressionPenalty));

    // Generate explanation
    const reason = this.generateReason(
      complementaryScore, relevanceScore, searchIntentScore,
      suppressionPenalty, profile
    );

    return {
      ad,
      score: Math.round(score * 10000) / 10000,
      relevanceScore: Math.round(relevanceScore * 1000) / 1000,
      complementaryScore: Math.round(complementaryScore * 1000) / 1000,
      recencyBoost: Math.round(recencyBoost * 1000) / 1000,
      bidWeight: Math.round(bidWeight * 1000) / 1000,
      suppressionPenalty: Math.round(suppressionPenalty * 1000) / 1000,
      reason,
    };
  }

  /**
   * Complementary Score: The most important signal.
   *
   * Checks if this ad's target categories are COMPLEMENTARY to what
   * the user recently purchased. Uses both explicit product relationships
   * and learned category relationships.
   *
   * Example: User bought a TV (Electronics > TVs)
   *   - "TV Wall Mount" ad gets HIGH complementary score
   *   - "Another TV" ad gets ZERO (it's the same category, suppressed)
   *   - "HDMI Cable" ad gets HIGH score (complementary relationship)
   */
  private computeComplementaryScore(adCategories: string[], profile: UserProfile): number {
    if (profile.purchaseHistory.length === 0) return 0.3; // No history = neutral

    const db = getDatabase();
    let maxScore = 0;

    const recentPurchaseCategories = [...new Set(
      profile.purchaseHistory.slice(0, 10).map(p => p.category)
    )];

    for (const adCat of adCategories) {
      for (const purchaseCat of recentPurchaseCategories) {
        // Check explicit category relationships
        const rel = db.prepare(`
          SELECT strength, co_purchase_count FROM category_relationships
          WHERE source_category = ? AND target_category = ?
        `).get(purchaseCat, adCat) as { strength: number; co_purchase_count: number } | undefined;

        if (rel) {
          // Strong relationship found
          const score = rel.strength * (1 + Math.log2(Math.max(1, rel.co_purchase_count)) * 0.1);
          maxScore = Math.max(maxScore, Math.min(1.0, score));
        }

        // Check product-level relationships
        const productRel = db.prepare(`
          SELECT MAX(pr.strength) as max_strength
          FROM product_relationships pr
          JOIN products p1 ON pr.source_product_id = p1.id
          JOIN products p2 ON pr.target_product_id = p2.id
          WHERE p1.category = ? AND p2.category = ?
          AND pr.relationship_type IN ('complementary', 'accessory', 'consumable')
        `).get(purchaseCat, adCat) as { max_strength: number | null } | undefined;

        if (productRel?.max_strength) {
          maxScore = Math.max(maxScore, productRel.max_strength);
        }
      }
    }

    return maxScore;
  }

  /**
   * Relevance Score: Does this ad match the user's general interests?
   */
  private computeRelevanceScore(adCategories: string[], profile: UserProfile): number {
    if (profile.interests.length === 0) return 0.3;

    let maxRelevance = 0;
    for (const adCat of adCategories) {
      const interest = profile.interests.find(i =>
        i.category.toLowerCase() === adCat.toLowerCase()
      );
      if (interest) {
        maxRelevance = Math.max(maxRelevance, interest.score);
      }
    }

    return maxRelevance;
  }

  /**
   * Search Intent Score: Does this ad match the user's recent searches?
   * This captures active intent — what the user is looking for RIGHT NOW.
   */
  private computeSearchIntentScore(ad: Ad, profile: UserProfile): number {
    if (profile.searchHistory.length === 0) return 0;

    let maxScore = 0;
    const adText = `${ad.title} ${ad.description || ''}`.toLowerCase();
    const adCategories = this.parseJsonArray(ad.targetCategories).map(c => c.toLowerCase());

    for (const search of profile.searchHistory) {
      // Category match
      if (search.category && adCategories.includes(search.category.toLowerCase())) {
        const daysSinceSearch = (Date.now() - new Date(search.timestamp).getTime()) / (1000 * 60 * 60 * 24);
        const recency = Math.max(0.1, 1 - daysSinceSearch / 30);
        maxScore = Math.max(maxScore, 0.7 * recency);
      }

      // Keyword match (simple text matching)
      const queryWords = search.query.toLowerCase().split(/\s+/);
      const matchCount = queryWords.filter(w => w.length > 2 && adText.includes(w)).length;
      if (matchCount > 0) {
        const matchScore = Math.min(1.0, matchCount / queryWords.length);
        const daysSinceSearch = (Date.now() - new Date(search.timestamp).getTime()) / (1000 * 60 * 60 * 24);
        const recency = Math.max(0.1, 1 - daysSinceSearch / 30);
        maxScore = Math.max(maxScore, matchScore * recency * 0.5);
      }
    }

    return maxScore;
  }

  /**
   * Normalize bid to 0-1 range.
   */
  private normalizeBid(bid: number): number {
    const db = getDatabase();
    const result = db.prepare(`
      SELECT MAX(bid) as max_bid FROM ads WHERE active = 1
    `).get() as { max_bid: number | null };

    const maxBid = result?.max_bid || bid || 1;
    return bid / maxBid;
  }

  /**
   * Recency Boost: Extra boost for ads related to very recent (last 7 days) activity.
   */
  private computeRecencyBoost(adCategories: string[], profile: UserProfile): number {
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    let boost = 0;

    // Check recent searches
    const recentSearchCategories = profile.searchHistory
      .filter(s => new Date(s.timestamp).getTime() > sevenDaysAgo && s.category)
      .map(s => s.category!.toLowerCase());

    for (const adCat of adCategories) {
      if (recentSearchCategories.includes(adCat.toLowerCase())) {
        boost = Math.max(boost, 0.8);
      }
    }

    // Check if complementary to very recent purchases (last 3 days)
    const threeDaysAgo = Date.now() - 3 * 24 * 60 * 60 * 1000;
    const veryRecentPurchases = profile.purchaseHistory
      .filter(p => new Date(p.purchasedAt).getTime() > threeDaysAgo);

    if (veryRecentPurchases.length > 0) {
      const db = getDatabase();
      for (const purchase of veryRecentPurchases) {
        for (const adCat of adCategories) {
          const rel = db.prepare(`
            SELECT strength FROM category_relationships
            WHERE source_category = ? AND target_category = ?
          `).get(purchase.category, adCat) as { strength: number } | undefined;

          if (rel) {
            boost = Math.max(boost, rel.strength * 0.9);
          }
        }
      }
    }

    return boost;
  }

  /**
   * Suppression Penalty: The key innovation.
   * If an ad targets a category the user just purchased from,
   * apply a near-total penalty to prevent showing it.
   *
   * Exception: If a "consumable" relationship exists between the purchased
   * category and the ad category (e.g., coffee machine -> coffee beans),
   * reduce the suppression significantly since consumables ARE useful.
   */
  private computeSuppressionPenalty(
    adCategories: string[],
    suppressedCategories: SuppressedCategory[]
  ): number {
    const db = getDatabase();

    for (const adCat of adCategories) {
      const suppression = suppressedCategories.find(
        s => s.category.toLowerCase() === adCat.toLowerCase()
      );
      if (suppression) {
        // Check if there's a consumable relationship that should bypass suppression
        const consumableRel = db.prepare(`
          SELECT relationship_type, strength FROM category_relationships
          WHERE source_category = ? AND target_category = ?
          AND relationship_type = 'consumable'
        `).get(suppression.category, adCat) as { relationship_type: string; strength: number } | undefined;

        if (consumableRel) {
          // Consumables in suppressed categories get a much lower penalty
          return this.SUPPRESSION_PENALTY * 0.15;
        }

        // Calculate how far through the suppression window we are
        const suppressedAt = new Date(suppression.suppressedAt).getTime();
        const expiresAt = new Date(suppression.expiresAt).getTime();
        const now = Date.now();
        const progress = (now - suppressedAt) / (expiresAt - suppressedAt);

        // Penalty decays over time: full penalty at start, reducing as expiry approaches
        // But even near expiry, maintain at least 50% penalty
        return this.SUPPRESSION_PENALTY * Math.max(0.5, 1 - progress * 0.5);
      }
    }
    return 0;
  }

  /**
   * Generate a human-readable reason for why this ad was ranked this way.
   */
  private generateReason(
    complementaryScore: number,
    relevanceScore: number,
    searchIntentScore: number,
    suppressionPenalty: number,
    profile: UserProfile
  ): string {
    const parts: string[] = [];

    if (suppressionPenalty > 0.5) {
      parts.push('Suppressed: user recently purchased from this category');
      return parts.join('. ');
    }

    if (complementaryScore > 0.5) {
      parts.push('Complements recent purchases');
    }
    if (searchIntentScore > 0.3) {
      parts.push('Matches recent search intent');
    }
    if (relevanceScore > 0.5) {
      parts.push('Aligns with user interests');
    }
    if (parts.length === 0) {
      parts.push('General recommendation based on profile');
    }

    return parts.join('. ');
  }

  private getCandidateAds(excludeAdIds: string[]): Ad[] {
    const db = getDatabase();
    const now = new Date().toISOString();

    let query = `
      SELECT a.* FROM ads a
      JOIN campaigns c ON a.campaign_id = c.id
      WHERE a.active = 1
      AND c.active = 1
      AND c.start_date <= ?
      AND c.end_date >= ?
      AND c.spent < c.budget
    `;
    const params: unknown[] = [now, now];

    if (excludeAdIds.length > 0) {
      query += ` AND a.id NOT IN (${excludeAdIds.map(() => '?').join(',')})`;
      params.push(...excludeAdIds);
    }

    const rows = db.prepare(query).all(...params) as any[];

    return rows.map(r => ({
      id: r.id,
      campaignId: r.campaign_id,
      productId: r.product_id,
      title: r.title,
      description: r.description,
      imageUrl: r.image_url,
      targetUrl: r.target_url,
      targetCategories: r.target_categories,
      bid: r.bid,
      metadata: JSON.parse(r.metadata || '{}'),
      active: Boolean(r.active),
      createdAt: r.created_at,
    }));
  }

  private recordImpressions(rankedAds: RankedAd[], userId: string): void {
    const db = getDatabase();
    const stmt = db.prepare(`
      INSERT INTO ad_impressions (id, ad_id, user_id, score, position, impression_at)
      VALUES (?, ?, ?, ?, ?, datetime('now'))
    `);

    const insertMany = db.transaction((ads: RankedAd[]) => {
      for (let i = 0; i < ads.length; i++) {
        stmt.run(uuid(), ads[i].ad.id, userId, ads[i].score, i + 1);
      }
    });

    insertMany(rankedAds);
  }

  private parseJsonArray(value: unknown): string[] {
    if (Array.isArray(value)) return value;
    if (typeof value === 'string') {
      try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return [];
  }
}
