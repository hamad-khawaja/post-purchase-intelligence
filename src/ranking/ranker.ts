import { getDatabase } from '../models/database';
import { RecommendationEngine } from '../engine/recommender';
import { UserProfiler } from '../engine/profiler';
import { RankedAd, AdPushEvent } from '../models/types';
import { v4 as uuid } from 'uuid';

/**
 * Ad Ranking System
 *
 * Manages the ranking pipeline and automatic ad pushing.
 * Ads above a score threshold get automatically pushed to users.
 * The dashboard shows real-time ranking distributions and push events.
 */
export class AdRanker {
  private engine: RecommendationEngine;
  private profiler: UserProfiler;
  private pushThreshold: number;
  private pushListeners: Array<(event: AdPushEvent) => void> = [];

  constructor(pushThreshold: number = 0.3) {
    this.profiler = new UserProfiler();
    this.engine = new RecommendationEngine(this.profiler);
    this.pushThreshold = pushThreshold;
  }

  /**
   * Get ranked ads for a user and automatically push those above threshold.
   */
  rankAndPush(userId: string, limit: number = 10): { ranked: RankedAd[]; pushed: AdPushEvent[] } {
    const response = this.engine.recommend({ userId, limit: limit * 2 });

    const pushed: AdPushEvent[] = [];
    const ranked = response.ads.slice(0, limit);

    // Auto-push ads above threshold
    for (const rankedAd of ranked) {
      if (rankedAd.score >= this.pushThreshold) {
        const pushEvent: AdPushEvent = {
          adId: rankedAd.ad.id,
          adTitle: rankedAd.ad.title,
          userId,
          score: rankedAd.score,
          reason: rankedAd.reason,
          pushedAt: new Date().toISOString(),
          category: this.parseCategories(rankedAd.ad.targetCategories)[0] || 'unknown',
        };
        pushed.push(pushEvent);
        this.recordPushEvent(pushEvent);
        this.notifyListeners(pushEvent);
      }
    }

    return { ranked, pushed };
  }

  /**
   * Get the current ranking distribution for the dashboard.
   */
  getRankingDistribution(): { range: string; count: number; percentage: number }[] {
    const db = getDatabase();
    const rows = db.prepare(`
      SELECT
        CASE
          WHEN score >= 0.8 THEN '0.8-1.0'
          WHEN score >= 0.6 THEN '0.6-0.8'
          WHEN score >= 0.4 THEN '0.4-0.6'
          WHEN score >= 0.2 THEN '0.2-0.4'
          ELSE '0.0-0.2'
        END as range,
        COUNT(*) as count
      FROM ad_impressions
      WHERE impression_at >= datetime('now', '-24 hours')
      GROUP BY range
      ORDER BY range DESC
    `).all() as { range: string; count: number }[];

    const total = rows.reduce((sum, r) => sum + r.count, 0) || 1;
    return rows.map(r => ({
      range: r.range,
      count: r.count,
      percentage: Math.round((r.count / total) * 10000) / 100,
    }));
  }

  /**
   * Get recent push events for the dashboard.
   */
  getRecentPushEvents(limit: number = 50): AdPushEvent[] {
    const db = getDatabase();
    const rows = db.prepare(`
      SELECT ad_id, ad_title, user_id, score, reason, pushed_at, category
      FROM ad_push_events
      ORDER BY pushed_at DESC
      LIMIT ?
    `).all(limit) as any[];

    return rows.map(r => ({
      adId: r.ad_id,
      adTitle: r.ad_title,
      userId: r.user_id,
      score: r.score,
      reason: r.reason,
      pushedAt: r.pushed_at,
      category: r.category,
    }));
  }

  /**
   * Record a click or conversion on an ad.
   */
  recordClick(impressionId: string): void {
    const db = getDatabase();
    db.prepare(`
      UPDATE ad_impressions SET clicked = 1, clicked_at = datetime('now')
      WHERE id = ?
    `).run(impressionId);
  }

  recordConversion(impressionId: string): void {
    const db = getDatabase();
    db.prepare(`
      UPDATE ad_impressions SET converted = 1, converted_at = datetime('now')
      WHERE id = ?
    `).run(impressionId);
  }

  /**
   * Register a listener for push events (used by WebSocket for real-time dashboard).
   */
  onPush(listener: (event: AdPushEvent) => void): void {
    this.pushListeners.push(listener);
  }

  removePushListener(listener: (event: AdPushEvent) => void): void {
    this.pushListeners = this.pushListeners.filter(l => l !== listener);
  }

  setPushThreshold(threshold: number): void {
    this.pushThreshold = Math.max(0, Math.min(1, threshold));
  }

  getPushThreshold(): number {
    return this.pushThreshold;
  }

  private recordPushEvent(event: AdPushEvent): void {
    const db = getDatabase();

    // Ensure push events table exists
    db.exec(`
      CREATE TABLE IF NOT EXISTS ad_push_events (
        id TEXT PRIMARY KEY,
        ad_id TEXT NOT NULL,
        ad_title TEXT NOT NULL,
        user_id TEXT NOT NULL,
        score REAL NOT NULL,
        reason TEXT,
        pushed_at TEXT NOT NULL,
        category TEXT
      )
    `);

    db.prepare(`
      INSERT INTO ad_push_events (id, ad_id, ad_title, user_id, score, reason, pushed_at, category)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(uuid(), event.adId, event.adTitle, event.userId, event.score,
           event.reason, event.pushedAt, event.category);
  }

  private notifyListeners(event: AdPushEvent): void {
    for (const listener of this.pushListeners) {
      try {
        listener(event);
      } catch {
        // Don't let listener errors break the ranking pipeline
      }
    }
  }

  private parseCategories(value: unknown): string[] {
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
