import express from 'express';
import cors from 'cors';
import http from 'http';
import { createApiRouter } from './api/routes';
import { AdRanker } from './ranking/ranker';
import { DashboardWebSocket } from './dashboard/websocket';
import { getDashboardHTML } from './dashboard/frontend';
import { getDatabase, closeDatabase } from './models/database';

const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.HOST || '0.0.0.0';
const PUSH_THRESHOLD = parseFloat(process.env.PUSH_THRESHOLD || '0.3');

const app = express();
const server = http.createServer(app);

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Initialize database
getDatabase();

// Initialize ranking engine
const ranker = new AdRanker(PUSH_THRESHOLD);

// API routes
app.use('/api', createApiRouter(ranker));

// Dashboard UI
app.get('/', (_req, res) => {
  res.setHeader('Content-Type', 'text/html');
  res.send(getDashboardHTML());
});

app.get('/dashboard', (_req, res) => {
  res.setHeader('Content-Type', 'text/html');
  res.send(getDashboardHTML());
});

// Health check
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    version: '1.0.0',
    uptime: process.uptime(),
    pushThreshold: ranker.getPushThreshold(),
  });
});

// WebSocket for real-time dashboard
new DashboardWebSocket(server, ranker);

// Start server
server.listen(PORT, HOST, () => {
  console.log(`
  ┌─────────────────────────────────────────────────┐
  │                                                   │
  │   Post-Purchase Intelligence Platform             │
  │                                                   │
  │   API:        http://${HOST}:${PORT}/api            │
  │   Dashboard:  http://${HOST}:${PORT}/dashboard      │
  │   WebSocket:  ws://${HOST}:${PORT}/ws/dashboard     │
  │   Health:     http://${HOST}:${PORT}/health         │
  │                                                   │
  │   Push Threshold: ${PUSH_THRESHOLD}                          │
  │                                                   │
  └─────────────────────────────────────────────────┘
  `);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('Shutting down...');
  server.close();
  closeDatabase();
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('Shutting down...');
  server.close();
  closeDatabase();
  process.exit(0);
});

export { app, server };
