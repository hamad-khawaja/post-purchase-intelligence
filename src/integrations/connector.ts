import axios, { AxiosInstance } from 'axios';
import { v4 as uuid } from 'uuid';
import { getDatabase } from '../models/database';
import { DataSource, FieldMapping, IngestEventRequest } from '../models/types';
import { UserProfiler } from '../engine/profiler';

/**
 * Integration Connector
 *
 * Manages external data sources (Shopify, WooCommerce, REST APIs, webhooks).
 * Handles field mapping from external formats to internal data model.
 * Supports both polling and webhook-based data ingestion.
 */
export class IntegrationConnector {
  private profiler: UserProfiler;
  private pollingIntervals: Map<string, NodeJS.Timeout> = new Map();

  constructor() {
    this.profiler = new UserProfiler();
  }

  /**
   * Register a new data source.
   */
  registerSource(source: Omit<DataSource, 'id' | 'createdAt'>): DataSource {
    const db = getDatabase();
    const id = uuid();
    const createdAt = new Date().toISOString();

    db.prepare(`
      INSERT INTO data_sources (id, name, type, base_url, api_key, headers, poll_interval_ms, webhook_secret, mappings, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, source.name, source.type, source.baseUrl,
      source.apiKey || null,
      JSON.stringify(source.headers || {}),
      source.pollIntervalMs || null,
      source.webhookSecret || null,
      JSON.stringify(source.mappings || []),
      source.active ? 1 : 0,
      createdAt
    );

    return { id, ...source, createdAt };
  }

  /**
   * List all registered data sources.
   */
  listSources(): DataSource[] {
    const db = getDatabase();
    const rows = db.prepare('SELECT * FROM data_sources ORDER BY created_at DESC').all() as any[];

    return rows.map(r => ({
      id: r.id,
      name: r.name,
      type: r.type,
      baseUrl: r.base_url,
      apiKey: r.api_key,
      headers: JSON.parse(r.headers || '{}'),
      pollIntervalMs: r.poll_interval_ms,
      webhookSecret: r.webhook_secret,
      mappings: JSON.parse(r.mappings || '[]'),
      active: Boolean(r.active),
      lastSyncAt: r.last_sync_at,
      createdAt: r.created_at,
    }));
  }

  /**
   * Update a data source.
   */
  updateSource(id: string, updates: Partial<DataSource>): void {
    const db = getDatabase();
    const fields: string[] = [];
    const values: unknown[] = [];

    if (updates.name !== undefined) { fields.push('name = ?'); values.push(updates.name); }
    if (updates.baseUrl !== undefined) { fields.push('base_url = ?'); values.push(updates.baseUrl); }
    if (updates.apiKey !== undefined) { fields.push('api_key = ?'); values.push(updates.apiKey); }
    if (updates.headers !== undefined) { fields.push('headers = ?'); values.push(JSON.stringify(updates.headers)); }
    if (updates.pollIntervalMs !== undefined) { fields.push('poll_interval_ms = ?'); values.push(updates.pollIntervalMs); }
    if (updates.mappings !== undefined) { fields.push('mappings = ?'); values.push(JSON.stringify(updates.mappings)); }
    if (updates.active !== undefined) { fields.push('active = ?'); values.push(updates.active ? 1 : 0); }

    if (fields.length > 0) {
      values.push(id);
      db.prepare(`UPDATE data_sources SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    }
  }

  /**
   * Delete a data source.
   */
  deleteSource(id: string): void {
    const db = getDatabase();
    this.stopPolling(id);
    db.prepare('DELETE FROM data_sources WHERE id = ?').run(id);
  }

  /**
   * Fetch data from an external API source.
   */
  async fetchFromSource(sourceId: string, endpoint: string = ''): Promise<unknown> {
    const db = getDatabase();
    const source = db.prepare('SELECT * FROM data_sources WHERE id = ?').get(sourceId) as any;
    if (!source) throw new Error(`Data source ${sourceId} not found`);

    const client = this.createClient(source);
    const response = await client.get(endpoint);

    // Update last sync time
    db.prepare('UPDATE data_sources SET last_sync_at = datetime("now") WHERE id = ?').run(sourceId);

    return response.data;
  }

  /**
   * Ingest an event from any source and process it.
   */
  ingestEvent(event: IngestEventRequest): void {
    const db = getDatabase();

    // Log the raw event
    db.prepare(`
      INSERT INTO event_log (id, user_id, event_type, data, source, timestamp)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(uuid(), event.userId, event.eventType, JSON.stringify(event.data),
           event.source, event.timestamp || new Date().toISOString());

    // Ensure user exists
    this.ensureUser(event.userId, event.source);

    // Process based on event type
    switch (event.eventType) {
      case 'purchase':
        this.processPurchaseEvent(event);
        break;
      case 'search':
        this.processSearchEvent(event);
        break;
      case 'browse':
        this.processBrowseEvent(event);
        break;
      case 'click':
        this.processClickEvent(event);
        break;
      case 'dismiss':
        this.processDismissEvent(event);
        break;
    }

    // Mark event as processed
    db.prepare(`
      UPDATE event_log SET processed = 1
      WHERE user_id = ? AND event_type = ? AND source = ?
      AND timestamp = ?
    `).run(event.userId, event.eventType, event.source,
           event.timestamp || new Date().toISOString());
  }

  /**
   * Process a webhook payload from an external source.
   */
  processWebhook(sourceId: string, payload: Record<string, unknown>): { processed: number } {
    const db = getDatabase();
    const source = db.prepare('SELECT * FROM data_sources WHERE id = ?').get(sourceId) as any;
    if (!source) throw new Error(`Data source ${sourceId} not found`);

    const mappings: FieldMapping[] = JSON.parse(source.mappings || '[]');
    const mapped = this.applyMappings(payload, mappings);
    let processed = 0;

    // Try to extract events from the mapped data
    if (mapped['purchase.productName'] || mapped['purchase.category']) {
      this.ingestEvent({
        userId: String(mapped['user.externalId'] || mapped['purchase.userId'] || 'unknown'),
        eventType: 'purchase',
        data: mapped,
        source: source.name,
      });
      processed++;
    }

    if (mapped['search.query']) {
      this.ingestEvent({
        userId: String(mapped['user.externalId'] || 'unknown'),
        eventType: 'search',
        data: mapped,
        source: source.name,
      });
      processed++;
    }

    db.prepare('UPDATE data_sources SET last_sync_at = datetime("now") WHERE id = ?').run(sourceId);
    return { processed };
  }

  /**
   * Start polling a data source at its configured interval.
   */
  startPolling(sourceId: string, endpoint: string, processCallback: (data: unknown) => void): void {
    const db = getDatabase();
    const source = db.prepare('SELECT * FROM data_sources WHERE id = ?').get(sourceId) as any;
    if (!source?.poll_interval_ms) return;

    this.stopPolling(sourceId);

    const interval = setInterval(async () => {
      try {
        const data = await this.fetchFromSource(sourceId, endpoint);
        processCallback(data);
      } catch (err) {
        console.error(`Polling error for source ${sourceId}:`, err);
      }
    }, source.poll_interval_ms);

    this.pollingIntervals.set(sourceId, interval);
  }

  /**
   * Stop polling a data source.
   */
  stopPolling(sourceId: string): void {
    const interval = this.pollingIntervals.get(sourceId);
    if (interval) {
      clearInterval(interval);
      this.pollingIntervals.delete(sourceId);
    }
  }

  /**
   * Stop all active polling.
   */
  stopAllPolling(): void {
    for (const [id] of this.pollingIntervals) {
      this.stopPolling(id);
    }
  }

  // --- Private Methods ---

  private createClient(source: any): AxiosInstance {
    const headers: Record<string, string> = JSON.parse(source.headers || '{}');

    if (source.api_key) {
      headers['Authorization'] = `Bearer ${source.api_key}`;
    }

    return axios.create({
      baseURL: source.base_url,
      headers,
      timeout: 30000,
    });
  }

  /**
   * Apply field mappings to transform external data to internal format.
   */
  private applyMappings(data: Record<string, unknown>, mappings: FieldMapping[]): Record<string, unknown> {
    const result: Record<string, unknown> = {};

    for (const mapping of mappings) {
      const value = this.getNestedValue(data, mapping.externalField);
      if (value !== undefined) {
        result[mapping.internalField] = mapping.transform
          ? this.applyTransform(value, mapping.transform)
          : value;
      }
    }

    return result;
  }

  private getNestedValue(obj: Record<string, unknown>, path: string): unknown {
    const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.');
    let current: unknown = obj;

    for (const part of parts) {
      if (current === null || current === undefined) return undefined;
      current = (current as Record<string, unknown>)[part];
    }

    return current;
  }

  private applyTransform(value: unknown, transform: string): unknown {
    switch (transform) {
      case 'lowercase': return String(value).toLowerCase();
      case 'uppercase': return String(value).toUpperCase();
      case 'trim': return String(value).trim();
      case 'to_number': return Number(value);
      case 'to_date': return new Date(String(value)).toISOString();
      default: return value;
    }
  }

  private ensureUser(externalId: string, source: string): void {
    const db = getDatabase();
    const existing = db.prepare('SELECT id FROM users WHERE external_id = ?').get(externalId);
    if (!existing) {
      db.prepare(`
        INSERT INTO users (id, external_id, metadata, created_at, updated_at)
        VALUES (?, ?, ?, datetime('now'), datetime('now'))
      `).run(uuid(), externalId, JSON.stringify({ source }));
    }
  }

  private getInternalUserId(externalId: string): string {
    const db = getDatabase();
    const row = db.prepare('SELECT id FROM users WHERE external_id = ?').get(externalId) as { id: string } | undefined;
    return row?.id || externalId;
  }

  private ensureProduct(data: Record<string, unknown>): string {
    const db = getDatabase();
    const externalId = String(data['purchase.productId'] || data['product.externalId'] || uuid());
    const existing = db.prepare('SELECT id FROM products WHERE external_id = ?').get(externalId) as { id: string } | undefined;

    if (existing) return existing.id;

    const id = uuid();
    db.prepare(`
      INSERT INTO products (id, external_id, name, category, subcategory, price, tags, created_at)
      VALUES (?, ?, ?, ?, ?, ?, '[]', datetime('now'))
    `).run(
      id, externalId,
      String(data['purchase.productName'] || 'Unknown'),
      String(data['purchase.category'] || data['product.category'] || 'General'),
      data['purchase.subcategory'] ? String(data['purchase.subcategory']) : null,
      Number(data['purchase.price'] || data['product.price'] || 0)
    );

    return id;
  }

  private processPurchaseEvent(event: IngestEventRequest): void {
    const userId = this.getInternalUserId(event.userId);
    const productId = this.ensureProduct(event.data);

    this.profiler.recordPurchase(
      userId,
      productId,
      String(event.data['purchase.productName'] || event.data.productName || 'Unknown'),
      String(event.data['purchase.category'] || event.data.category || 'General'),
      event.data['purchase.subcategory'] as string | undefined || event.data.subcategory as string | undefined,
      Number(event.data['purchase.price'] || event.data.price || 0),
      Number(event.data['purchase.quantity'] || event.data.quantity || 1),
      event.source
    );
  }

  private processSearchEvent(event: IngestEventRequest): void {
    const userId = this.getInternalUserId(event.userId);
    this.profiler.recordSearch(
      userId,
      String(event.data['search.query'] || event.data.query || ''),
      event.data['search.category'] as string | undefined || event.data.category as string | undefined,
      event.data['search.resultClicked'] as string | undefined || event.data.resultClicked as string | undefined,
      event.source
    );
  }

  private processBrowseEvent(event: IngestEventRequest): void {
    const userId = this.getInternalUserId(event.userId);
    const category = String(event.data.category || event.data['browse.category'] || '');
    if (category) {
      // Browsing shows mild interest
      const db = getDatabase();
      db.prepare(`
        INSERT INTO user_interests (user_id, category, score, source, last_updated)
        VALUES (?, ?, 0.05, 'browse', datetime('now'))
        ON CONFLICT(user_id, category) DO UPDATE SET
          score = MIN(1.0, score + 0.03),
          last_updated = datetime('now')
      `).run(userId, category);
    }
  }

  private processClickEvent(event: IngestEventRequest): void {
    // Click on an ad - record for metrics
    const impressionId = String(event.data.impressionId || '');
    if (impressionId) {
      const db = getDatabase();
      db.prepare(`
        UPDATE ad_impressions SET clicked = 1, clicked_at = datetime('now')
        WHERE id = ?
      `).run(impressionId);
    }
  }

  private processDismissEvent(event: IngestEventRequest): void {
    const userId = this.getInternalUserId(event.userId);
    const category = String(event.data.category || '');
    if (category) {
      // User dismissed an ad — suppress that category
      this.profiler.suppressCategory(userId, category, 'user_dismissed', undefined, 14);
    }
  }
}
