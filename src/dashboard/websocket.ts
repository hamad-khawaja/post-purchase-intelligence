import { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { AdRanker } from '../ranking/ranker';
import { MetricsEngine } from './metrics';
import { AdPushEvent } from '../models/types';

/**
 * WebSocket server for real-time dashboard updates.
 *
 * Streams:
 * - Push events as they happen
 * - Metrics updates at configurable intervals
 * - Ranking distribution changes
 */
export class DashboardWebSocket {
  private wss: WebSocketServer;
  private metrics: MetricsEngine;
  private ranker: AdRanker;
  private metricsInterval: NodeJS.Timeout | null = null;
  private clients: Set<WebSocket> = new Set();

  constructor(server: HttpServer, ranker: AdRanker) {
    this.metrics = new MetricsEngine();
    this.ranker = ranker;

    this.wss = new WebSocketServer({ server, path: '/ws/dashboard' });

    this.wss.on('connection', (ws: WebSocket) => {
      this.clients.add(ws);
      console.log(`Dashboard client connected (${this.clients.size} total)`);

      // Send initial state
      this.sendToClient(ws, {
        type: 'init',
        data: {
          metrics: this.metrics.getDashboardMetrics(),
          rankingDistribution: this.ranker.getRankingDistribution(),
          pushThreshold: this.ranker.getPushThreshold(),
        },
      });

      ws.on('message', (raw: Buffer) => {
        try {
          const msg = JSON.parse(raw.toString());
          this.handleClientMessage(ws, msg);
        } catch {
          // Ignore malformed messages
        }
      });

      ws.on('close', () => {
        this.clients.delete(ws);
        console.log(`Dashboard client disconnected (${this.clients.size} total)`);
      });
    });

    // Listen for push events and broadcast them
    this.ranker.onPush((event: AdPushEvent) => {
      this.broadcast({
        type: 'push_event',
        data: event,
      });
    });

    // Periodically broadcast updated metrics
    this.startMetricsBroadcast();
  }

  /**
   * Handle messages from dashboard clients.
   */
  private handleClientMessage(ws: WebSocket, msg: { type: string; data?: any }): void {
    switch (msg.type) {
      case 'get_metrics':
        this.sendToClient(ws, {
          type: 'metrics',
          data: this.metrics.getDashboardMetrics(msg.data?.hours || 24),
        });
        break;

      case 'get_timeseries':
        this.sendToClient(ws, {
          type: 'timeseries',
          data: this.metrics.getTimeSeries(
            msg.data?.metric || 'impressions',
            msg.data?.interval || 60,
            msg.data?.hours || 24
          ),
        });
        break;

      case 'get_user_metrics':
        if (msg.data?.userId) {
          this.sendToClient(ws, {
            type: 'user_metrics',
            data: this.metrics.getUserMetrics(msg.data.userId),
          });
        }
        break;

      case 'set_push_threshold':
        if (typeof msg.data?.threshold === 'number') {
          this.ranker.setPushThreshold(msg.data.threshold);
          this.broadcast({
            type: 'threshold_updated',
            data: { threshold: this.ranker.getPushThreshold() },
          });
        }
        break;
    }
  }

  /**
   * Broadcast a message to all connected dashboard clients.
   */
  private broadcast(msg: object): void {
    const payload = JSON.stringify(msg);
    for (const client of this.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  }

  /**
   * Send a message to a single client.
   */
  private sendToClient(ws: WebSocket, msg: object): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  /**
   * Start periodic metrics broadcast (every 10 seconds).
   */
  private startMetricsBroadcast(intervalMs: number = 10000): void {
    this.metricsInterval = setInterval(() => {
      if (this.clients.size > 0) {
        this.broadcast({
          type: 'metrics',
          data: this.metrics.getDashboardMetrics(),
        });
      }
    }, intervalMs);
  }

  /**
   * Clean up resources.
   */
  close(): void {
    if (this.metricsInterval) {
      clearInterval(this.metricsInterval);
    }
    this.wss.close();
  }
}
