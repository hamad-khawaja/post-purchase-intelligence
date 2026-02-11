# Post-Purchase Intelligence (PPI)

An AI-powered real-time ad personalization platform that recommends **complementary products** after a purchase — not the same product from a different store.

If someone just bought a TV, they don't need another TV. They need a wall mount, an HDMI cable, or a soundbar.

## The Problem

Traditional ad recommendation systems show users products similar to what they just bought. This leads to:
- Wasted ad impressions (showing TV ads to someone who just bought a TV)
- Poor user experience (irrelevant recommendations)
- Low conversion rates (users aren't buying the same product twice)

## The Solution

PPI builds a user profile from multiple data points and uses a scoring engine to:

1. **Suppress** recently-purchased categories (no more "buy another TV" ads)
2. **Boost** complementary products (TV → wall mount, HDMI cable, soundbar)
3. **Factor in** search intent (what the user is actively looking for)
4. **Learn** category relationships from purchase sequences across users
5. **Rank and auto-push** ads above a configurable score threshold

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     REST API + WebSocket                     │
├──────────┬──────────┬──────────┬──────────┬─────────────────┤
│  Event   │  Recom-  │ Campaign │ Data     │   Dashboard     │
│ Ingest   │ mendation│ Manager  │ Sources  │   (Real-time)   │
├──────────┴──────────┴──────────┴──────────┴─────────────────┤
│                    Ad Ranking Engine                          │
│  ┌──────────┐ ┌──────────────┐ ┌──────────┐ ┌────────────┐ │
│  │Complemen-│ │  Relevance   │ │  Search  │ │Suppression │ │
│  │tary Score│ │    Score     │ │  Intent  │ │  Penalty   │ │
│  └──────────┘ └──────────────┘ └──────────┘ └────────────┘ │
├─────────────────────────────────────────────────────────────┤
│                  User Profiling Engine                        │
│  ┌──────────┐ ┌──────────────┐ ┌──────────┐ ┌────────────┐ │
│  │ Purchase │ │   Search     │ │ Interest │ │  Category  │ │
│  │ History  │ │   History    │ │  Scores  │ │ Suppressor │ │
│  └──────────┘ └──────────────┘ └──────────┘ └────────────┘ │
├─────────────────────────────────────────────────────────────┤
│              Integration Layer (API Connectors)              │
│  REST APIs  │  Webhooks  │  Shopify  │  WooCommerce        │
└─────────────────────────────────────────────────────────────┘
```

## Quick Start

```bash
# Install dependencies
npm install

# Seed the database with demo data
npm run seed

# Start the server
npm run dev

# Open the dashboard
open http://localhost:3000/dashboard
```

## API Reference

### Get Recommendations

```bash
# Get personalized ad recommendations for a user
curl -X POST http://localhost:3000/api/recommend \
  -H "Content-Type: application/json" \
  -d '{"userId": "<user-id>", "limit": 5}'
```

### Ingest Events

```bash
# Record a purchase
curl -X POST http://localhost:3000/api/events \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "user-123",
    "eventType": "purchase",
    "data": {
      "productName": "Samsung 65\" 4K TV",
      "category": "Electronics",
      "price": 899.99
    },
    "source": "shopify"
  }'

# Record a search
curl -X POST http://localhost:3000/api/events \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "user-123",
    "eventType": "search",
    "data": {
      "query": "TV wall mount",
      "category": "TV Accessories"
    },
    "source": "web"
  }'

# Batch ingest
curl -X POST http://localhost:3000/api/events/batch \
  -H "Content-Type: application/json" \
  -d '{"events": [...]}'
```

### Products & Relationships

```bash
# Register a product
curl -X POST http://localhost:3000/api/products \
  -H "Content-Type: application/json" \
  -d '{
    "externalId": "sku-12345",
    "name": "TV Wall Mount",
    "category": "TV Accessories",
    "price": 49.99
  }'

# Define complementary relationship
curl -X POST http://localhost:3000/api/products/relationships \
  -H "Content-Type: application/json" \
  -d '{
    "sourceProductId": "<tv-id>",
    "targetProductId": "<mount-id>",
    "relationshipType": "complementary",
    "strength": 0.9
  }'

# Define category-level relationship
curl -X POST http://localhost:3000/api/categories/relationships \
  -H "Content-Type: application/json" \
  -d '{
    "sourceCategory": "Electronics",
    "targetCategory": "TV Accessories",
    "relationshipType": "complementary",
    "strength": 0.9
  }'
```

### Campaigns & Ads

```bash
# Create a campaign
curl -X POST http://localhost:3000/api/campaigns \
  -H "Content-Type: application/json" \
  -d '{
    "name": "TV Accessories Spring Sale",
    "advertiserId": "adv-123",
    "budget": 5000,
    "dailyBudgetCap": 500
  }'

# Create an ad
curl -X POST http://localhost:3000/api/ads \
  -H "Content-Type: application/json" \
  -d '{
    "campaignId": "<campaign-id>",
    "title": "Premium TV Wall Mount - 50% Off",
    "description": "Full-motion wall mount fits 32-75 inch TVs",
    "targetUrl": "https://example.com/mount",
    "targetCategories": ["TV Accessories"],
    "bid": 2.5
  }'
```

### Data Source Integration

```bash
# Register an external data source
curl -X POST http://localhost:3000/api/sources \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Shopify Store",
    "type": "rest_api",
    "baseUrl": "https://mystore.myshopify.com/admin/api/2024-01",
    "apiKey": "shpat_xxxxx",
    "mappings": [
      {
        "externalField": "order.line_items[0].title",
        "internalField": "purchase.productName"
      },
      {
        "externalField": "order.line_items[0].price",
        "internalField": "purchase.price",
        "transform": "to_number"
      }
    ],
    "active": true
  }'

# Receive webhook from external source
curl -X POST http://localhost:3000/api/webhooks/<source-id> \
  -H "Content-Type: application/json" \
  -d '{ "order": { "line_items": [...] } }'
```

### Dashboard & Metrics

```bash
# Get dashboard metrics
curl http://localhost:3000/api/dashboard/metrics?hours=24

# Get time-series data
curl "http://localhost:3000/api/dashboard/timeseries?metric=impressions&hours=24"

# Get ranking distribution
curl http://localhost:3000/api/dashboard/ranking-distribution

# Get recent push events
curl http://localhost:3000/api/dashboard/push-events?limit=50

# Update push threshold
curl -X PUT http://localhost:3000/api/dashboard/settings/push-threshold \
  -H "Content-Type: application/json" \
  -d '{"threshold": 0.4}'
```

## Scoring Algorithm

Each ad is scored against a user profile using this formula:

```
finalScore = (complementaryScore × 0.35)
           + (relevanceScore     × 0.25)
           + (searchIntentScore  × 0.20)
           + (bidWeight          × 0.10)
           + (recencyBoost       × 0.10)
           - suppressionPenalty
```

| Signal | Weight | Description |
|--------|--------|-------------|
| Complementary Score | 35% | How well the ad complements recent purchases |
| Relevance Score | 25% | Match to user's general interests |
| Search Intent | 20% | Match to recent search queries |
| Bid Weight | 10% | Normalized advertiser bid |
| Recency Boost | 10% | Boost for very recent activity signals |
| Suppression Penalty | -95% | Near-total penalty for recently purchased categories |

## Relationship Types

| Type | Example | Suppression |
|------|---------|-------------|
| `complementary` | TV → Wall Mount | Fully suppressed for source category |
| `accessory` | Phone → Phone Case | Fully suppressed for source category |
| `consumable` | Coffee Machine → Coffee Beans | Partially bypasses suppression |
| `upgrade` | iPhone 14 → iPhone 15 | Fully suppressed for source category |
| `bundle_companion` | Printer → Paper | Fully suppressed for source category |

## Dashboard

The real-time dashboard at `/dashboard` shows:
- **Impressions, CTR, Conversion Rate** — standard ad metrics
- **Suppression Rate** — percentage of irrelevant ads blocked
- **Complementary Hit Rate** — percentage of shown ads that were complementary
- **Ranking Distribution** — histogram of ad scores
- **Live Push Feed** — real-time stream of ads being pushed to users
- **Users — Purchase History & Recommendations** — expandable user cards with purchase history, suppressed categories, and personalized product recommendations with relevance scores
- **Category Performance** — per-category breakdown of metrics

The dashboard connects via WebSocket for real-time updates and falls back to HTTP polling.

### Users Panel

![Dashboard Users Panel](dashboard-users.jpg)

Each user card shows their purchase history, suppressed categories, and AI-ranked product recommendations with scores.

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | 3000 | Server port |
| `HOST` | 0.0.0.0 | Server host |
| `DB_PATH` | ./data/ppi.db | SQLite database path |
| `PUSH_THRESHOLD` | 0.3 | Score threshold for auto-pushing ads |

## Tech Stack

- **Runtime**: Node.js + TypeScript
- **Database**: SQLite (via better-sqlite3) — no external DB needed
- **API**: Express.js REST API
- **Real-time**: WebSocket (ws) for dashboard streaming
- **Frontend**: Single embedded HTML page (no build step)
