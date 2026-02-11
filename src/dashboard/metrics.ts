import { getDatabase } from '../models/database';
import {
  DashboardMetrics,
  CategoryMetric,
  AdPushEvent,
  RankingBucket,
} from '../models/types';

/**
 * Dashboard Metrics Engine
 *
 * Computes real-time metrics for the dashboard including:
 * - Impressions, clicks, conversions, CTR
 * - Suppression rate (how many ads were suppressed)
 * - Complementary hit rate (how many shown ads were complementary)
 * - Category-level breakdowns
 * - Ranking distributions
 * - Recent push events
 */
export class MetricsEngine {
  /**
   * Get comprehensive dashboard metrics.
   */
  getDashboardMetrics(timeRangeHours: number = 24): DashboardMetrics {
    const cutoff = this.getCutoff(timeRangeHours);

    return {
      ...this.getOverviewMetrics(cutoff),
      topCategories: this.getTopCategories(cutoff),
      recentPushes: this.getRecentPushes(),
      rankingDistribution: this.getRankingDistribution(cutoff),
    };
  }

  /**
   * Get overview numbers: impressions, clicks, conversions, rates.
   */
  private getOverviewMetrics(cutoff: string): {
    totalImpressions: number;
    totalClicks: number;
    totalConversions: number;
    ctr: number;
    conversionRate: number;
    avgRelevanceScore: number;
    suppressionRate: number;
    complementaryHitRate: number;
  } {
    const db = getDatabase();

    const stats = db.prepare(`
      SELECT
        COUNT(*) as total_impressions,
        SUM(clicked) as total_clicks,
        SUM(converted) as total_conversions,
        AVG(score) as avg_score
      FROM ad_impressions
      WHERE impression_at >= ?
    `).get(cutoff) as any;

    const totalImpressions = stats.total_impressions || 0;
    const totalClicks = stats.total_clicks || 0;
    const totalConversions = stats.total_conversions || 0;
    const avgScore = stats.avg_score || 0;

    // Suppression rate: what % of candidate ads were suppressed (score < 0.05)
    const suppressionStats = db.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN score < 0.05 THEN 1 ELSE 0 END) as suppressed
      FROM ad_impressions
      WHERE impression_at >= ?
    `).get(cutoff) as any;

    const suppressionRate = suppressionStats.total > 0
      ? (suppressionStats.suppressed / suppressionStats.total)
      : 0;

    // Complementary hit rate: what % of shown ads had score > 0.5
    const compStats = db.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN score >= 0.5 THEN 1 ELSE 0 END) as complementary
      FROM ad_impressions
      WHERE impression_at >= ? AND score > 0.05
    `).get(cutoff) as any;

    const complementaryHitRate = compStats.total > 0
      ? (compStats.complementary / compStats.total)
      : 0;

    return {
      totalImpressions,
      totalClicks,
      totalConversions,
      ctr: totalImpressions > 0 ? Math.round((totalClicks / totalImpressions) * 10000) / 100 : 0,
      conversionRate: totalClicks > 0 ? Math.round((totalConversions / totalClicks) * 10000) / 100 : 0,
      avgRelevanceScore: Math.round(avgScore * 1000) / 1000,
      suppressionRate: Math.round(suppressionRate * 10000) / 100,
      complementaryHitRate: Math.round(complementaryHitRate * 10000) / 100,
    };
  }

  /**
   * Get top performing categories.
   */
  private getTopCategories(cutoff: string): CategoryMetric[] {
    const db = getDatabase();

    const rows = db.prepare(`
      SELECT
        a.target_categories,
        COUNT(ai.id) as impressions,
        SUM(ai.clicked) as clicks,
        SUM(ai.converted) as conversions,
        AVG(ai.score) as avg_score
      FROM ad_impressions ai
      JOIN ads a ON ai.ad_id = a.id
      WHERE ai.impression_at >= ?
      GROUP BY a.target_categories
      ORDER BY impressions DESC
      LIMIT 20
    `).all(cutoff) as any[];

    const categoryMap = new Map<string, CategoryMetric>();

    for (const row of rows) {
      let categories: string[];
      try {
        categories = JSON.parse(row.target_categories || '[]');
      } catch {
        categories = [row.target_categories || 'Unknown'];
      }

      for (const category of categories) {
        const existing = categoryMap.get(category);
        if (existing) {
          existing.impressions += row.impressions;
          existing.clicks += row.clicks || 0;
          existing.conversions += row.conversions || 0;
          existing.avgScore = (existing.avgScore + (row.avg_score || 0)) / 2;
        } else {
          categoryMap.set(category, {
            category,
            impressions: row.impressions,
            clicks: row.clicks || 0,
            conversions: row.conversions || 0,
            ctr: 0,
            avgScore: row.avg_score || 0,
          });
        }
      }
    }

    return Array.from(categoryMap.values())
      .map(c => ({
        ...c,
        ctr: c.impressions > 0 ? Math.round((c.clicks / c.impressions) * 10000) / 100 : 0,
        avgScore: Math.round(c.avgScore * 1000) / 1000,
      }))
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, 10);
  }

  /**
   * Get recent push events.
   */
  private getRecentPushes(limit: number = 25): AdPushEvent[] {
    const db = getDatabase();

    // Ensure the table exists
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
   * Get ranking distribution for histogram.
   */
  private getRankingDistribution(cutoff: string): RankingBucket[] {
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
      WHERE impression_at >= ?
      GROUP BY range
      ORDER BY range DESC
    `).all(cutoff) as { range: string; count: number }[];

    const total = rows.reduce((sum, r) => sum + r.count, 0) || 1;

    // Ensure all buckets exist
    const allBuckets = ['0.8-1.0', '0.6-0.8', '0.4-0.6', '0.2-0.4', '0.0-0.2'];
    return allBuckets.map(range => {
      const found = rows.find(r => r.range === range);
      return {
        range,
        count: found?.count || 0,
        percentage: found ? Math.round((found.count / total) * 10000) / 100 : 0,
      };
    });
  }

  /**
   * Get time-series data for charts.
   */
  getTimeSeries(
    metric: 'impressions' | 'clicks' | 'conversions' | 'avg_score',
    intervalMinutes: number = 60,
    timeRangeHours: number = 24
  ): { timestamp: string; value: number }[] {
    const db = getDatabase();
    const cutoff = this.getCutoff(timeRangeHours);

    let valueExpr: string;
    switch (metric) {
      case 'impressions': valueExpr = 'COUNT(*)'; break;
      case 'clicks': valueExpr = 'SUM(clicked)'; break;
      case 'conversions': valueExpr = 'SUM(converted)'; break;
      case 'avg_score': valueExpr = 'AVG(score)'; break;
    }

    const rows = db.prepare(`
      SELECT
        strftime('%Y-%m-%dT%H:', impression_at) ||
        printf('%02d', (CAST(strftime('%M', impression_at) AS INTEGER) / ${intervalMinutes}) * ${intervalMinutes}) ||
        ':00Z' as bucket,
        ${valueExpr} as value
      FROM ad_impressions
      WHERE impression_at >= ?
      GROUP BY bucket
      ORDER BY bucket ASC
    `).all(cutoff) as { bucket: string; value: number }[];

    return rows.map(r => ({
      timestamp: r.bucket,
      value: r.value || 0,
    }));
  }

  /**
   * Get per-user summary for a specific user.
   */
  getUserMetrics(userId: string): {
    totalImpressions: number;
    totalClicks: number;
    totalConversions: number;
    ctr: number;
    suppressedCategories: string[];
    topInterests: { category: string; score: number }[];
    recentPurchases: { productName: string; category: string; purchasedAt: string }[];
  } {
    const db = getDatabase();

    const stats = db.prepare(`
      SELECT
        COUNT(*) as total_impressions,
        SUM(clicked) as total_clicks,
        SUM(converted) as total_conversions
      FROM ad_impressions
      WHERE user_id = ?
    `).get(userId) as any;

    const suppressed = db.prepare(`
      SELECT category FROM suppressed_categories
      WHERE user_id = ? AND expires_at > datetime('now')
    `).all(userId) as { category: string }[];

    const interests = db.prepare(`
      SELECT category, score FROM user_interests
      WHERE user_id = ?
      ORDER BY score DESC
      LIMIT 10
    `).all(userId) as { category: string; score: number }[];

    const purchases = db.prepare(`
      SELECT product_name, category, purchased_at
      FROM purchases
      WHERE user_id = ?
      ORDER BY purchased_at DESC
      LIMIT 10
    `).all(userId) as any[];

    const totalImpressions = stats.total_impressions || 0;
    const totalClicks = stats.total_clicks || 0;

    return {
      totalImpressions,
      totalClicks,
      totalConversions: stats.total_conversions || 0,
      ctr: totalImpressions > 0 ? Math.round((totalClicks / totalImpressions) * 10000) / 100 : 0,
      suppressedCategories: suppressed.map(s => s.category),
      topInterests: interests,
      recentPurchases: purchases.map((p: any) => ({
        productName: p.product_name,
        category: p.category,
        purchasedAt: p.purchased_at,
      })),
    };
  }

  private getCutoff(hours: number): string {
    return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
  }
}
