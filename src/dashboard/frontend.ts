/**
 * Serves the dashboard frontend as an embedded HTML page.
 * No build step needed — single HTML file with inline CSS and JS.
 */
export function getDashboardHTML(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Post-Purchase Intelligence Dashboard</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #0f1117;
      color: #e1e4e8;
      min-height: 100vh;
    }

    /* Header */
    .header {
      background: #161b22;
      border-bottom: 1px solid #30363d;
      padding: 16px 24px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .header h1 {
      font-size: 20px;
      font-weight: 600;
      color: #f0f6fc;
    }
    .header h1 span { color: #58a6ff; }
    .header .status {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 13px;
      color: #8b949e;
    }
    .header .status .dot {
      width: 8px; height: 8px;
      border-radius: 50%;
      background: #f85149;
    }
    .header .status .dot.connected { background: #3fb950; }

    /* Main Grid */
    .dashboard {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 16px;
      padding: 24px;
      max-width: 1400px;
      margin: 0 auto;
    }

    /* Metric Cards */
    .metric-card {
      background: #161b22;
      border: 1px solid #30363d;
      border-radius: 8px;
      padding: 20px;
    }
    .metric-card .label {
      font-size: 12px;
      color: #8b949e;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin-bottom: 8px;
    }
    .metric-card .value {
      font-size: 28px;
      font-weight: 700;
      color: #f0f6fc;
    }
    .metric-card .value.positive { color: #3fb950; }
    .metric-card .value.highlight { color: #58a6ff; }
    .metric-card .subtitle {
      font-size: 12px;
      color: #8b949e;
      margin-top: 4px;
    }

    /* Wide Cards */
    .wide-card {
      grid-column: span 2;
      background: #161b22;
      border: 1px solid #30363d;
      border-radius: 8px;
      padding: 20px;
    }
    .full-card {
      grid-column: span 4;
      background: #161b22;
      border: 1px solid #30363d;
      border-radius: 8px;
      padding: 20px;
    }
    .card-title {
      font-size: 14px;
      font-weight: 600;
      color: #f0f6fc;
      margin-bottom: 16px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    /* Ranking Distribution */
    .ranking-bars {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .rank-bar {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .rank-bar .label {
      font-size: 12px;
      color: #8b949e;
      width: 50px;
      text-align: right;
    }
    .rank-bar .bar-bg {
      flex: 1;
      height: 24px;
      background: #21262d;
      border-radius: 4px;
      overflow: hidden;
    }
    .rank-bar .bar-fill {
      height: 100%;
      border-radius: 4px;
      transition: width 0.5s ease;
      display: flex;
      align-items: center;
      padding-left: 8px;
      font-size: 11px;
      font-weight: 600;
      color: white;
    }
    .rank-bar .bar-fill.high { background: #3fb950; }
    .rank-bar .bar-fill.medium { background: #58a6ff; }
    .rank-bar .bar-fill.low { background: #d29922; }
    .rank-bar .bar-fill.very-low { background: #f85149; }
    .rank-bar .pct {
      font-size: 12px;
      color: #8b949e;
      width: 50px;
    }

    /* Push Events Feed */
    .push-feed {
      max-height: 350px;
      overflow-y: auto;
    }
    .push-event {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px 0;
      border-bottom: 1px solid #21262d;
    }
    .push-event:last-child { border-bottom: none; }
    .push-event .info { flex: 1; }
    .push-event .info .title {
      font-size: 13px;
      color: #f0f6fc;
      font-weight: 500;
    }
    .push-event .info .meta {
      font-size: 11px;
      color: #8b949e;
      margin-top: 2px;
    }
    .push-event .score-badge {
      background: #21262d;
      border-radius: 12px;
      padding: 4px 10px;
      font-size: 12px;
      font-weight: 600;
    }
    .push-event .score-badge.high { color: #3fb950; }
    .push-event .score-badge.medium { color: #58a6ff; }
    .push-event .score-badge.low { color: #d29922; }

    /* Category Table */
    .category-table {
      width: 100%;
      border-collapse: collapse;
    }
    .category-table th {
      font-size: 11px;
      color: #8b949e;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      text-align: left;
      padding: 8px 12px;
      border-bottom: 1px solid #30363d;
    }
    .category-table td {
      font-size: 13px;
      padding: 10px 12px;
      border-bottom: 1px solid #21262d;
    }
    .category-table tr:hover { background: #1c2128; }

    /* Threshold Control */
    .threshold-control {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .threshold-control input[type="range"] {
      width: 120px;
      accent-color: #58a6ff;
    }
    .threshold-control .threshold-val {
      font-size: 13px;
      font-weight: 600;
      color: #58a6ff;
    }

    /* Scrollbar */
    ::-webkit-scrollbar { width: 6px; }
    ::-webkit-scrollbar-track { background: #161b22; }
    ::-webkit-scrollbar-thumb { background: #30363d; border-radius: 3px; }
    ::-webkit-scrollbar-thumb:hover { background: #484f58; }

    /* Refresh badge */
    .refresh-badge {
      font-size: 11px;
      color: #8b949e;
      font-weight: normal;
    }

    /* Empty state */
    .empty-state {
      text-align: center;
      padding: 40px 20px;
      color: #8b949e;
    }
    .empty-state p { font-size: 14px; margin-bottom: 8px; }
    .empty-state .hint { font-size: 12px; }
  </style>
</head>
<body>
  <div class="header">
    <h1><span>PPI</span> Post-Purchase Intelligence</h1>
    <div class="status">
      <div class="dot" id="ws-status"></div>
      <span id="ws-label">Connecting...</span>
    </div>
  </div>

  <div class="dashboard">
    <!-- Top Metrics Row -->
    <div class="metric-card">
      <div class="label">Total Impressions</div>
      <div class="value" id="m-impressions">0</div>
      <div class="subtitle">Last 24 hours</div>
    </div>
    <div class="metric-card">
      <div class="label">Click-Through Rate</div>
      <div class="value highlight" id="m-ctr">0%</div>
      <div class="subtitle">Clicks / Impressions</div>
    </div>
    <div class="metric-card">
      <div class="label">Conversion Rate</div>
      <div class="value positive" id="m-conversion">0%</div>
      <div class="subtitle">Conversions / Clicks</div>
    </div>
    <div class="metric-card">
      <div class="label">Suppression Rate</div>
      <div class="value" id="m-suppression">0%</div>
      <div class="subtitle">Irrelevant ads blocked</div>
    </div>

    <!-- Second Row Metrics -->
    <div class="metric-card">
      <div class="label">Avg Relevance Score</div>
      <div class="value highlight" id="m-avgscore">0</div>
      <div class="subtitle">Higher is better</div>
    </div>
    <div class="metric-card">
      <div class="label">Complementary Hit Rate</div>
      <div class="value positive" id="m-complementary">0%</div>
      <div class="subtitle">Post-purchase relevance</div>
    </div>
    <div class="metric-card">
      <div class="label">Total Clicks</div>
      <div class="value" id="m-clicks">0</div>
      <div class="subtitle">Last 24 hours</div>
    </div>
    <div class="metric-card">
      <div class="label">Conversions</div>
      <div class="value positive" id="m-conversions">0</div>
      <div class="subtitle">Last 24 hours</div>
    </div>

    <!-- Ranking Distribution -->
    <div class="wide-card">
      <div class="card-title">
        <span>Ad Ranking Distribution</span>
        <span class="refresh-badge">Auto-refreshing</span>
      </div>
      <div class="ranking-bars" id="ranking-bars">
        <div class="empty-state"><p>No ranking data yet</p></div>
      </div>
    </div>

    <!-- Live Push Feed -->
    <div class="wide-card">
      <div class="card-title">
        <span>Live Ad Push Feed</span>
        <div class="threshold-control">
          <span style="font-size:11px;color:#8b949e">Threshold:</span>
          <input type="range" id="threshold-slider" min="0" max="100" value="30">
          <span class="threshold-val" id="threshold-display">0.30</span>
        </div>
      </div>
      <div class="push-feed" id="push-feed">
        <div class="empty-state">
          <p>No push events yet</p>
          <div class="hint">Ads above the threshold will appear here in real-time</div>
        </div>
      </div>
    </div>

    <!-- Category Performance Table -->
    <div class="full-card">
      <div class="card-title">
        <span>Category Performance</span>
      </div>
      <table class="category-table">
        <thead>
          <tr>
            <th>Category</th>
            <th>Impressions</th>
            <th>Clicks</th>
            <th>Conversions</th>
            <th>CTR</th>
            <th>Avg Score</th>
          </tr>
        </thead>
        <tbody id="category-tbody">
          <tr><td colspan="6" style="text-align:center;color:#8b949e;padding:20px">No category data yet</td></tr>
        </tbody>
      </table>
    </div>
  </div>

  <script>
    // --- WebSocket Connection ---
    let ws;
    let pushEvents = [];

    function connect() {
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(protocol + '//' + location.host + '/ws/dashboard');

      ws.onopen = () => {
        document.getElementById('ws-status').classList.add('connected');
        document.getElementById('ws-label').textContent = 'Connected';
      };

      ws.onclose = () => {
        document.getElementById('ws-status').classList.remove('connected');
        document.getElementById('ws-label').textContent = 'Disconnected - reconnecting...';
        setTimeout(connect, 3000);
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        switch (msg.type) {
          case 'init':
            updateMetrics(msg.data.metrics);
            updateRankingBars(msg.data.rankingDistribution);
            document.getElementById('threshold-slider').value = Math.round(msg.data.pushThreshold * 100);
            document.getElementById('threshold-display').textContent = msg.data.pushThreshold.toFixed(2);
            break;
          case 'metrics':
            updateMetrics(msg.data);
            break;
          case 'push_event':
            addPushEvent(msg.data);
            break;
          case 'threshold_updated':
            document.getElementById('threshold-slider').value = Math.round(msg.data.threshold * 100);
            document.getElementById('threshold-display').textContent = msg.data.threshold.toFixed(2);
            break;
        }
      };
    }

    // --- Update Functions ---
    function updateMetrics(m) {
      document.getElementById('m-impressions').textContent = m.totalImpressions.toLocaleString();
      document.getElementById('m-ctr').textContent = m.ctr + '%';
      document.getElementById('m-conversion').textContent = m.conversionRate + '%';
      document.getElementById('m-suppression').textContent = m.suppressionRate + '%';
      document.getElementById('m-avgscore').textContent = m.avgRelevanceScore;
      document.getElementById('m-complementary').textContent = m.complementaryHitRate + '%';
      document.getElementById('m-clicks').textContent = m.totalClicks.toLocaleString();
      document.getElementById('m-conversions').textContent = m.totalConversions.toLocaleString();

      if (m.rankingDistribution) {
        updateRankingBars(m.rankingDistribution);
      }
      if (m.topCategories && m.topCategories.length > 0) {
        updateCategoryTable(m.topCategories);
      }
      if (m.recentPushes && m.recentPushes.length > 0) {
        pushEvents = m.recentPushes;
        renderPushFeed();
      }
    }

    function updateRankingBars(distribution) {
      if (!distribution || distribution.length === 0) return;

      const container = document.getElementById('ranking-bars');
      const colors = { '0.8-1.0': 'high', '0.6-0.8': 'high', '0.4-0.6': 'medium', '0.2-0.4': 'low', '0.0-0.2': 'very-low' };

      container.innerHTML = distribution.map(d => {
        const width = Math.max(2, d.percentage);
        return '<div class="rank-bar">' +
          '<div class="label">' + d.range + '</div>' +
          '<div class="bar-bg"><div class="bar-fill ' + (colors[d.range] || 'medium') + '" style="width:' + width + '%">' + d.count + '</div></div>' +
          '<div class="pct">' + d.percentage + '%</div>' +
        '</div>';
      }).join('');
    }

    function addPushEvent(event) {
      pushEvents.unshift(event);
      if (pushEvents.length > 50) pushEvents = pushEvents.slice(0, 50);
      renderPushFeed();
    }

    function renderPushFeed() {
      const feed = document.getElementById('push-feed');
      if (pushEvents.length === 0) {
        feed.innerHTML = '<div class="empty-state"><p>No push events yet</p></div>';
        return;
      }

      feed.innerHTML = pushEvents.map(e => {
        const scoreClass = e.score >= 0.7 ? 'high' : e.score >= 0.4 ? 'medium' : 'low';
        const time = new Date(e.pushedAt).toLocaleTimeString();
        return '<div class="push-event">' +
          '<div class="info">' +
            '<div class="title">' + escapeHtml(e.adTitle) + '</div>' +
            '<div class="meta">' + escapeHtml(e.category) + ' &middot; ' + escapeHtml(e.reason || '') + ' &middot; ' + time + '</div>' +
          '</div>' +
          '<div class="score-badge ' + scoreClass + '">' + e.score.toFixed(3) + '</div>' +
        '</div>';
      }).join('');
    }

    function updateCategoryTable(categories) {
      const tbody = document.getElementById('category-tbody');
      tbody.innerHTML = categories.map(c =>
        '<tr>' +
          '<td>' + escapeHtml(c.category) + '</td>' +
          '<td>' + c.impressions + '</td>' +
          '<td>' + c.clicks + '</td>' +
          '<td>' + c.conversions + '</td>' +
          '<td>' + c.ctr + '%</td>' +
          '<td>' + c.avgScore + '</td>' +
        '</tr>'
      ).join('');
    }

    function escapeHtml(str) {
      if (!str) return '';
      return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    // --- Threshold Slider ---
    document.getElementById('threshold-slider').addEventListener('input', function() {
      const val = (this.value / 100).toFixed(2);
      document.getElementById('threshold-display').textContent = val;
    });
    document.getElementById('threshold-slider').addEventListener('change', function() {
      const val = this.value / 100;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'set_push_threshold', data: { threshold: val } }));
      }
    });

    // --- Polling fallback for metrics (in case WS disconnects) ---
    setInterval(async () => {
      try {
        const res = await fetch('/api/dashboard/metrics');
        if (res.ok) {
          const data = await res.json();
          updateMetrics(data);
        }
      } catch { /* ignore */ }
    }, 30000);

    // --- Connect ---
    connect();
  </script>
</body>
</html>`;
}
