import { v4 as uuid } from 'uuid';
import { getDatabase } from '../models/database';
import {
  UserProfile,
  Purchase,
  SearchEvent,
  Interest,
  SuppressedCategory,
  AffinityScore,
} from '../models/types';

// Default suppression window: 30 days after purchasing a product,
// don't recommend ads for that same category
const DEFAULT_SUPPRESSION_DAYS = 30;

// How far back to look for purchase history when building profile
const PURCHASE_HISTORY_DAYS = 180;

// How far back to look for search history
const SEARCH_HISTORY_DAYS = 30;

export class UserProfiler {
  /**
   * Build a complete user profile from all available data.
   * This profile is used by the recommendation engine.
   */
  buildProfile(userId: string): UserProfile {
    const purchases = this.getPurchaseHistory(userId);
    const searches = this.getSearchHistory(userId);
    const interests = this.computeInterests(userId, purchases, searches);
    const suppressed = this.getSuppressedCategories(userId);
    const affinities = this.computeAffinityScores(userId, purchases, searches);

    return {
      userId,
      purchaseHistory: purchases,
      searchHistory: searches,
      interests,
      suppressedCategories: suppressed,
      affinityScores: affinities,
      lastUpdated: new Date().toISOString(),
    };
  }

  /**
   * Record a purchase and update the user profile accordingly.
   * This triggers category suppression so the user won't see ads
   * for the same category they just bought from.
   */
  recordPurchase(
    userId: string,
    productId: string,
    productName: string,
    category: string,
    subcategory: string | undefined,
    price: number,
    quantity: number,
    source: string
  ): Purchase {
    const db = getDatabase();
    const purchase: Purchase = {
      id: uuid(),
      userId,
      productId,
      productName,
      category,
      subcategory,
      price,
      quantity,
      purchasedAt: new Date().toISOString(),
      source,
    };

    db.prepare(`
      INSERT INTO purchases (id, user_id, product_id, product_name, category, subcategory, price, quantity, purchased_at, source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      purchase.id, purchase.userId, purchase.productId, purchase.productName,
      purchase.category, purchase.subcategory || null, purchase.price,
      purchase.quantity, purchase.purchasedAt, purchase.source
    );

    // Suppress this category so user doesn't see ads for what they just bought
    this.suppressCategory(userId, category, 'recent_purchase', productId);

    // Update interest scores
    this.updateInterestFromPurchase(userId, category, price);

    // Learn category relationships from purchase sequences
    this.learnCategoryRelationships(userId, category);

    return purchase;
  }

  /**
   * Record a search event. Search queries reveal user intent
   * and are weighted heavily in recommendations.
   */
  recordSearch(
    userId: string,
    query: string,
    category: string | undefined,
    resultClicked: string | undefined,
    source: string
  ): SearchEvent {
    const db = getDatabase();
    const event: SearchEvent = {
      id: uuid(),
      userId,
      query,
      category,
      resultClicked,
      timestamp: new Date().toISOString(),
      source,
    };

    db.prepare(`
      INSERT INTO search_events (id, user_id, query, category, result_clicked, timestamp, source)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(event.id, event.userId, event.query, event.category || null,
           event.resultClicked || null, event.timestamp, event.source);

    // Boost interest for searched category
    if (category) {
      this.boostInterest(userId, category, 'search', 0.15);
    }

    return event;
  }

  /**
   * Suppress a category for a user. This is the core mechanism that
   * prevents showing "buy another TV" ads after a TV purchase.
   */
  suppressCategory(
    userId: string,
    category: string,
    reason: SuppressedCategory['reason'],
    productId?: string,
    durationDays: number = DEFAULT_SUPPRESSION_DAYS
  ): void {
    const db = getDatabase();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000);

    db.prepare(`
      INSERT OR REPLACE INTO suppressed_categories (user_id, category, reason, suppressed_at, expires_at, product_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(userId, category, reason, now.toISOString(), expiresAt.toISOString(), productId || null);
  }

  // --- Private Methods ---

  private getPurchaseHistory(userId: string): Purchase[] {
    const db = getDatabase();
    const cutoff = new Date(Date.now() - PURCHASE_HISTORY_DAYS * 24 * 60 * 60 * 1000).toISOString();

    const rows = db.prepare(`
      SELECT id, user_id, product_id, product_name, category, subcategory,
             price, quantity, purchased_at, source
      FROM purchases
      WHERE user_id = ? AND purchased_at >= ?
      ORDER BY purchased_at DESC
    `).all(userId, cutoff) as any[];

    return rows.map(r => ({
      id: r.id,
      userId: r.user_id,
      productId: r.product_id,
      productName: r.product_name,
      category: r.category,
      subcategory: r.subcategory,
      price: r.price,
      quantity: r.quantity,
      purchasedAt: r.purchased_at,
      source: r.source,
    }));
  }

  private getSearchHistory(userId: string): SearchEvent[] {
    const db = getDatabase();
    const cutoff = new Date(Date.now() - SEARCH_HISTORY_DAYS * 24 * 60 * 60 * 1000).toISOString();

    const rows = db.prepare(`
      SELECT id, user_id, query, category, result_clicked, timestamp, source
      FROM search_events
      WHERE user_id = ? AND timestamp >= ?
      ORDER BY timestamp DESC
    `).all(userId, cutoff) as any[];

    return rows.map(r => ({
      id: r.id,
      userId: r.user_id,
      query: r.query,
      category: r.category,
      resultClicked: r.result_clicked,
      timestamp: r.timestamp,
      source: r.source,
    }));
  }

  getSuppressedCategories(userId: string): SuppressedCategory[] {
    const db = getDatabase();
    const now = new Date().toISOString();

    // Only return non-expired suppressions
    const rows = db.prepare(`
      SELECT user_id, category, reason, suppressed_at, expires_at, product_id
      FROM suppressed_categories
      WHERE user_id = ? AND expires_at > ?
    `).all(userId, now) as any[];

    return rows.map(r => ({
      category: r.category,
      reason: r.reason,
      suppressedAt: r.suppressed_at,
      expiresAt: r.expires_at,
      productId: r.product_id,
    }));
  }

  /**
   * Compute interest scores from purchases and searches.
   * Purchases are weighted more heavily than searches.
   * Recent activity is weighted more than old activity.
   */
  private computeInterests(
    userId: string,
    purchases: Purchase[],
    searches: SearchEvent[]
  ): Interest[] {
    const interestMap = new Map<string, { score: number; source: Interest['source']; lastUpdated: string }>();

    // Purchases contribute interest (weight: base 0.3, + recency boost)
    for (const purchase of purchases) {
      const daysSincePurchase = (Date.now() - new Date(purchase.purchasedAt).getTime()) / (1000 * 60 * 60 * 24);
      const recencyMultiplier = Math.max(0.1, 1 - daysSincePurchase / PURCHASE_HISTORY_DAYS);
      const contribution = 0.3 * recencyMultiplier * Math.min(purchase.price / 100, 1.5);

      const existing = interestMap.get(purchase.category);
      if (existing) {
        existing.score = Math.min(1.0, existing.score + contribution);
        existing.source = 'purchase';
        if (purchase.purchasedAt > existing.lastUpdated) {
          existing.lastUpdated = purchase.purchasedAt;
        }
      } else {
        interestMap.set(purchase.category, {
          score: Math.min(1.0, contribution),
          source: 'purchase',
          lastUpdated: purchase.purchasedAt,
        });
      }
    }

    // Searches contribute interest (weight: 0.15 per search)
    for (const search of searches) {
      if (!search.category) continue;
      const daysSinceSearch = (Date.now() - new Date(search.timestamp).getTime()) / (1000 * 60 * 60 * 24);
      const recencyMultiplier = Math.max(0.1, 1 - daysSinceSearch / SEARCH_HISTORY_DAYS);
      const contribution = 0.15 * recencyMultiplier;
      // Extra boost if they clicked a result
      const clickBoost = search.resultClicked ? 0.1 : 0;

      const existing = interestMap.get(search.category);
      if (existing) {
        existing.score = Math.min(1.0, existing.score + contribution + clickBoost);
        if (search.timestamp > existing.lastUpdated) {
          existing.lastUpdated = search.timestamp;
        }
      } else {
        interestMap.set(search.category, {
          score: Math.min(1.0, contribution + clickBoost),
          source: 'search',
          lastUpdated: search.timestamp,
        });
      }
    }

    // Also pull stored interests
    const db = getDatabase();
    const storedInterests = db.prepare(`
      SELECT category, score, source, last_updated
      FROM user_interests
      WHERE user_id = ?
    `).all(userId) as any[];

    for (const row of storedInterests) {
      const existing = interestMap.get(row.category);
      if (existing) {
        // Merge: take max of computed and stored
        existing.score = Math.min(1.0, Math.max(existing.score, row.score));
      } else {
        interestMap.set(row.category, {
          score: row.score,
          source: row.source,
          lastUpdated: row.last_updated,
        });
      }
    }

    return Array.from(interestMap.entries()).map(([category, data]) => ({
      category,
      score: Math.round(data.score * 1000) / 1000,
      source: data.source,
      lastUpdated: data.lastUpdated,
    }));
  }

  /**
   * Compute affinity scores. Affinities are category-level preferences
   * with a decay mechanism so old interests fade over time.
   */
  private computeAffinityScores(
    userId: string,
    purchases: Purchase[],
    searches: SearchEvent[]
  ): AffinityScore[] {
    const affinities = new Map<string, AffinityScore>();

    // Count category touches
    const categoryCounts = new Map<string, number>();
    for (const p of purchases) {
      categoryCounts.set(p.category, (categoryCounts.get(p.category) || 0) + 2); // Purchases count double
    }
    for (const s of searches) {
      if (s.category) {
        categoryCounts.set(s.category, (categoryCounts.get(s.category) || 0) + 1);
      }
    }

    const maxCount = Math.max(...categoryCounts.values(), 1);

    for (const [category, count] of categoryCounts) {
      const normalizedScore = count / maxCount;
      // Higher-touched categories decay slower (user is genuinely interested)
      const decayRate = normalizedScore > 0.5 ? 0.02 : 0.05;

      affinities.set(category, {
        category,
        score: Math.round(normalizedScore * 1000) / 1000,
        decayRate,
        lastUpdated: new Date().toISOString(),
      });
    }

    return Array.from(affinities.values());
  }

  private updateInterestFromPurchase(userId: string, category: string, price: number): void {
    const db = getDatabase();
    const boost = Math.min(0.5, 0.2 + price / 500);

    // Upsert interest
    db.prepare(`
      INSERT INTO user_interests (user_id, category, score, source, last_updated)
      VALUES (?, ?, ?, 'purchase', datetime('now'))
      ON CONFLICT(user_id, category) DO UPDATE SET
        score = MIN(1.0, score + ?),
        source = 'purchase',
        last_updated = datetime('now')
    `).run(userId, category, boost, boost);
  }

  private boostInterest(userId: string, category: string, source: string, amount: number): void {
    const db = getDatabase();
    db.prepare(`
      INSERT INTO user_interests (user_id, category, score, source, last_updated)
      VALUES (?, ?, ?, ?, datetime('now'))
      ON CONFLICT(user_id, category) DO UPDATE SET
        score = MIN(1.0, score + ?),
        last_updated = datetime('now')
    `).run(userId, category, amount, source, amount);
  }

  /**
   * Learn category relationships from purchase sequences.
   * If a user buys from Category A and then Category B within 60 days,
   * strengthen the A->B relationship.
   */
  private learnCategoryRelationships(userId: string, justPurchasedCategory: string): void {
    const db = getDatabase();
    const lookbackDays = 60;
    const cutoff = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000).toISOString();

    // Find recent purchases in OTHER categories
    const recentCategories = db.prepare(`
      SELECT DISTINCT category FROM purchases
      WHERE user_id = ? AND category != ? AND purchased_at >= ?
    `).all(userId, justPurchasedCategory, cutoff) as { category: string }[];

    for (const row of recentCategories) {
      // Strengthen the relationship: previous category -> just purchased category
      db.prepare(`
        INSERT INTO category_relationships (source_category, target_category, relationship_type, strength, co_purchase_count)
        VALUES (?, ?, 'complementary', 0.1, 1)
        ON CONFLICT(source_category, target_category) DO UPDATE SET
          strength = MIN(1.0, strength + 0.05),
          co_purchase_count = co_purchase_count + 1,
          updated_at = datetime('now')
      `).run(row.category, justPurchasedCategory);
    }
  }
}
