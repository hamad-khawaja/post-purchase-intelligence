import { Router, Request, Response } from 'express';
import { v4 as uuid } from 'uuid';
import { getDatabase } from '../models/database';
import { RecommendationEngine } from '../engine/recommender';
import { UserProfiler } from '../engine/profiler';
import { AdRanker } from '../ranking/ranker';
import { IntegrationConnector } from '../integrations/connector';
import { MetricsEngine } from '../dashboard/metrics';

export function createApiRouter(ranker: AdRanker): Router {
  const router = Router();
  const profiler = new UserProfiler();
  const engine = new RecommendationEngine(profiler);
  const connector = new IntegrationConnector();
  const metrics = new MetricsEngine();

  // ========================================================================
  // Recommendations
  // ========================================================================

  /**
   * POST /api/recommend
   * Get personalized ad recommendations for a user.
   * This is the primary endpoint developers integrate with.
   */
  router.post('/recommend', (req: Request, res: Response) => {
    try {
      const { userId, limit, excludeAdIds, context } = req.body;
      if (!userId) {
        return res.status(400).json({ error: 'userId is required' });
      }

      const result = ranker.rankAndPush(userId, limit || 10);
      const profile = profiler.buildProfile(userId);

      res.json({
        userId,
        ads: result.ranked,
        pushed: result.pushed.length,
        profileSnapshot: {
          suppressedCategories: profile.suppressedCategories.map(s => s.category),
          topInterests: profile.interests
            .sort((a, b) => b.score - a.score)
            .slice(0, 5)
            .map(i => ({ category: i.category, score: i.score })),
          recentPurchaseCategories: [...new Set(
            profile.purchaseHistory.slice(0, 5).map(p => p.category)
          )],
        },
        requestId: uuid(),
        processedAt: new Date().toISOString(),
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ========================================================================
  // Event Ingestion
  // ========================================================================

  /**
   * POST /api/events
   * Ingest events (purchases, searches, clicks, etc.)
   */
  router.post('/events', (req: Request, res: Response) => {
    try {
      const { userId, eventType, data, source } = req.body;
      if (!userId || !eventType) {
        return res.status(400).json({ error: 'userId and eventType are required' });
      }

      connector.ingestEvent({
        userId,
        eventType,
        data: data || {},
        source: source || 'api',
        timestamp: new Date().toISOString(),
      });

      res.json({ status: 'ok', message: `Event ${eventType} ingested for user ${userId}` });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * POST /api/events/batch
   * Ingest multiple events at once.
   */
  router.post('/events/batch', (req: Request, res: Response) => {
    try {
      const { events } = req.body;
      if (!Array.isArray(events)) {
        return res.status(400).json({ error: 'events array is required' });
      }

      let processed = 0;
      let errors = 0;

      for (const event of events) {
        try {
          connector.ingestEvent({
            userId: event.userId,
            eventType: event.eventType,
            data: event.data || {},
            source: event.source || 'api',
            timestamp: event.timestamp || new Date().toISOString(),
          });
          processed++;
        } catch {
          errors++;
        }
      }

      res.json({ status: 'ok', processed, errors, total: events.length });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ========================================================================
  // User Profiles
  // ========================================================================

  /**
   * GET /api/users/:userId/profile
   * Get a user's computed profile.
   */
  router.get('/users/:userId/profile', (req: Request, res: Response) => {
    try {
      const { userId } = req.params;
      const profile = profiler.buildProfile(userId);
      res.json(profile);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * GET /api/users/:userId/metrics
   * Get metrics for a specific user.
   */
  router.get('/users/:userId/metrics', (req: Request, res: Response) => {
    try {
      const { userId } = req.params;
      const userMetrics = metrics.getUserMetrics(userId);
      res.json(userMetrics);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ========================================================================
  // Products & Relationships
  // ========================================================================

  /**
   * POST /api/products
   * Register a product.
   */
  router.post('/products', (req: Request, res: Response) => {
    try {
      const { externalId, name, category, subcategory, price, tags, metadata } = req.body;
      if (!externalId || !name || !category) {
        return res.status(400).json({ error: 'externalId, name, and category are required' });
      }

      const db = getDatabase();
      const id = uuid();
      db.prepare(`
        INSERT INTO products (id, external_id, name, category, subcategory, price, tags, metadata)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, externalId, name, category, subcategory || null,
             price || 0, JSON.stringify(tags || []), JSON.stringify(metadata || {}));

      res.status(201).json({ id, externalId, name, category });
    } catch (err: any) {
      if (err.message?.includes('UNIQUE constraint')) {
        return res.status(409).json({ error: 'Product with this externalId already exists' });
      }
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * POST /api/products/relationships
   * Define a relationship between products (e.g., TV -> Wall Mount = complementary).
   */
  router.post('/products/relationships', (req: Request, res: Response) => {
    try {
      const { sourceProductId, targetProductId, relationshipType, strength } = req.body;
      if (!sourceProductId || !targetProductId || !relationshipType) {
        return res.status(400).json({
          error: 'sourceProductId, targetProductId, and relationshipType are required',
        });
      }

      const db = getDatabase();
      db.prepare(`
        INSERT OR REPLACE INTO product_relationships
        (source_product_id, target_product_id, relationship_type, strength, source, created_at)
        VALUES (?, ?, ?, ?, 'manual', datetime('now'))
      `).run(sourceProductId, targetProductId, relationshipType, strength || 0.7);

      res.status(201).json({ status: 'ok' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * POST /api/categories/relationships
   * Define a category-level relationship (e.g., TVs -> TV Mounts = complementary).
   */
  router.post('/categories/relationships', (req: Request, res: Response) => {
    try {
      const { sourceCategory, targetCategory, relationshipType, strength } = req.body;
      if (!sourceCategory || !targetCategory) {
        return res.status(400).json({ error: 'sourceCategory and targetCategory are required' });
      }

      const db = getDatabase();
      db.prepare(`
        INSERT OR REPLACE INTO category_relationships
        (source_category, target_category, relationship_type, strength, co_purchase_count, updated_at)
        VALUES (?, ?, ?, ?, 0, datetime('now'))
      `).run(sourceCategory, targetCategory, relationshipType || 'complementary', strength || 0.7);

      res.status(201).json({ status: 'ok' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ========================================================================
  // Campaigns & Ads
  // ========================================================================

  /**
   * POST /api/campaigns
   * Create a new ad campaign.
   */
  router.post('/campaigns', (req: Request, res: Response) => {
    try {
      const { name, advertiserId, budget, dailyBudgetCap, startDate, endDate, targetingRules } = req.body;
      if (!name || !advertiserId || !budget) {
        return res.status(400).json({ error: 'name, advertiserId, and budget are required' });
      }

      const db = getDatabase();
      const id = uuid();
      db.prepare(`
        INSERT INTO campaigns (id, name, advertiser_id, budget, spent, daily_budget_cap, start_date, end_date, targeting_rules, active)
        VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, 1)
      `).run(
        id, name, advertiserId, budget,
        dailyBudgetCap || budget,
        startDate || new Date().toISOString(),
        endDate || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        JSON.stringify(targetingRules || [])
      );

      res.status(201).json({ id, name, advertiserId, budget });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * GET /api/campaigns
   * List all campaigns.
   */
  router.get('/campaigns', (_req: Request, res: Response) => {
    try {
      const db = getDatabase();
      const campaigns = db.prepare('SELECT * FROM campaigns ORDER BY created_at DESC').all();
      res.json(campaigns);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * POST /api/ads
   * Create an ad within a campaign.
   */
  router.post('/ads', (req: Request, res: Response) => {
    try {
      const { campaignId, productId, title, description, imageUrl, targetUrl, targetCategories, bid, metadata } = req.body;
      if (!campaignId || !title || !targetUrl) {
        return res.status(400).json({ error: 'campaignId, title, and targetUrl are required' });
      }

      const db = getDatabase();
      const id = uuid();
      db.prepare(`
        INSERT INTO ads (id, campaign_id, product_id, title, description, image_url, target_url, target_categories, bid, metadata, active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `).run(
        id, campaignId, productId || null, title, description || '',
        imageUrl || null, targetUrl,
        JSON.stringify(targetCategories || []),
        bid || 1.0, JSON.stringify(metadata || {})
      );

      res.status(201).json({ id, campaignId, title, targetCategories });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * GET /api/ads
   * List all ads.
   */
  router.get('/ads', (_req: Request, res: Response) => {
    try {
      const db = getDatabase();
      const ads = db.prepare('SELECT * FROM ads ORDER BY created_at DESC').all();
      res.json(ads);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ========================================================================
  // Ad Interaction Tracking
  // ========================================================================

  /**
   * POST /api/impressions/:id/click
   * Record a click on an ad impression.
   */
  router.post('/impressions/:id/click', (req: Request, res: Response) => {
    try {
      ranker.recordClick(req.params.id);
      res.json({ status: 'ok' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * POST /api/impressions/:id/convert
   * Record a conversion on an ad impression.
   */
  router.post('/impressions/:id/convert', (req: Request, res: Response) => {
    try {
      ranker.recordConversion(req.params.id);
      res.json({ status: 'ok' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ========================================================================
  // Data Sources / Integrations
  // ========================================================================

  /**
   * POST /api/sources
   * Register a new external data source.
   */
  router.post('/sources', (req: Request, res: Response) => {
    try {
      const source = connector.registerSource(req.body);
      res.status(201).json(source);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * GET /api/sources
   * List all data sources.
   */
  router.get('/sources', (_req: Request, res: Response) => {
    try {
      const sources = connector.listSources();
      res.json(sources);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * PUT /api/sources/:id
   * Update a data source.
   */
  router.put('/sources/:id', (req: Request, res: Response) => {
    try {
      connector.updateSource(req.params.id, req.body);
      res.json({ status: 'ok' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * DELETE /api/sources/:id
   * Delete a data source.
   */
  router.delete('/sources/:id', (req: Request, res: Response) => {
    try {
      connector.deleteSource(req.params.id);
      res.json({ status: 'ok' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * POST /api/sources/:id/fetch
   * Manually trigger a fetch from an external data source.
   */
  router.post('/sources/:id/fetch', async (req: Request, res: Response) => {
    try {
      const data = await connector.fetchFromSource(req.params.id, req.body.endpoint || '');
      res.json({ status: 'ok', data });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * POST /api/webhooks/:sourceId
   * Receive webhook from an external data source.
   */
  router.post('/webhooks/:sourceId', (req: Request, res: Response) => {
    try {
      const result = connector.processWebhook(req.params.sourceId, req.body);
      res.json({ status: 'ok', ...result });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ========================================================================
  // Dashboard / Metrics
  // ========================================================================

  /**
   * GET /api/dashboard/metrics
   * Get comprehensive dashboard metrics.
   */
  router.get('/dashboard/metrics', (req: Request, res: Response) => {
    try {
      const hours = parseInt(req.query.hours as string) || 24;
      const dashMetrics = metrics.getDashboardMetrics(hours);
      res.json(dashMetrics);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * GET /api/dashboard/timeseries
   * Get time-series data for charts.
   */
  router.get('/dashboard/timeseries', (req: Request, res: Response) => {
    try {
      const metric = (req.query.metric as string) || 'impressions';
      const interval = parseInt(req.query.interval as string) || 60;
      const hours = parseInt(req.query.hours as string) || 24;

      const data = metrics.getTimeSeries(
        metric as any,
        interval,
        hours
      );
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * GET /api/dashboard/ranking-distribution
   * Get current ranking distribution.
   */
  router.get('/dashboard/ranking-distribution', (_req: Request, res: Response) => {
    try {
      const distribution = ranker.getRankingDistribution();
      res.json(distribution);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * GET /api/dashboard/push-events
   * Get recent ad push events.
   */
  router.get('/dashboard/push-events', (req: Request, res: Response) => {
    try {
      const limit = parseInt(req.query.limit as string) || 50;
      const events = ranker.getRecentPushEvents(limit);
      res.json(events);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * GET /api/dashboard/users
   * Get all users with purchase history and recommended products.
   */
  router.get('/dashboard/users', (_req: Request, res: Response) => {
    try {
      const db = getDatabase();
      const users = db.prepare('SELECT id, external_id, email FROM users ORDER BY created_at DESC').all() as any[];

      const result = users.map((user: any) => {
        const purchases = db.prepare(`
          SELECT product_name, category, price, purchased_at
          FROM purchases
          WHERE user_id = ?
          ORDER BY purchased_at DESC
        `).all(user.id) as any[];

        const suppressed = profiler.getSuppressedCategories(user.id);

        let recommendations: any[] = [];
        try {
          const rankResult = ranker.rankAndPush(user.id, 5);
          recommendations = rankResult.ranked.map(r => ({
            title: r.ad.title,
            category: JSON.parse(typeof r.ad.targetCategories === 'string' ? r.ad.targetCategories : JSON.stringify(r.ad.targetCategories || [])),
            score: r.score,
            reason: r.reason,
          }));
        } catch { /* user may have no recommendations */ }

        return {
          id: user.id,
          email: user.external_id,
          purchases: purchases.map((p: any) => ({
            productName: p.product_name,
            category: p.category,
            price: p.price,
            purchasedAt: p.purchased_at,
          })),
          suppressedCategories: suppressed.map(s => s.category),
          recommendations,
        };
      });

      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * PUT /api/dashboard/settings/push-threshold
   * Update the auto-push threshold.
   */
  router.put('/dashboard/settings/push-threshold', (req: Request, res: Response) => {
    try {
      const { threshold } = req.body;
      if (typeof threshold !== 'number' || threshold < 0 || threshold > 1) {
        return res.status(400).json({ error: 'threshold must be a number between 0 and 1' });
      }
      ranker.setPushThreshold(threshold);
      res.json({ status: 'ok', threshold: ranker.getPushThreshold() });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}
