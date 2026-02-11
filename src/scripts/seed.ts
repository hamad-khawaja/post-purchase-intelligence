import { v4 as uuid } from 'uuid';
import { getDatabase } from '../models/database';
import { UserProfiler } from '../engine/profiler';
import { IntegrationConnector } from '../integrations/connector';

/**
 * Seed script: Populates the database with realistic e-commerce data
 * to demonstrate the post-purchase intelligence system.
 *
 * Scenario:
 * - Multiple users with different purchase histories
 * - Products across categories with defined complementary relationships
 * - Ad campaigns targeting various categories
 * - Shows how the system recommends complementary products, not repeats
 */

const db = getDatabase();
const profiler = new UserProfiler();
const connector = new IntegrationConnector();

console.log('Seeding database...\n');

// ============================================================================
// 1. Products
// ============================================================================
console.log('Creating products...');

const products: { id: string; externalId: string; name: string; category: string; subcategory: string; price: number; tags: string[] }[] = [
  // Electronics - TVs
  { id: uuid(), externalId: 'tv-samsung-65', name: 'Samsung 65" 4K Smart TV', category: 'Electronics', subcategory: 'TVs', price: 899.99, tags: ['samsung', 'tv', '4k', 'smart-tv'] },
  { id: uuid(), externalId: 'tv-lg-55', name: 'LG 55" OLED TV', category: 'Electronics', subcategory: 'TVs', price: 1299.99, tags: ['lg', 'tv', 'oled'] },

  // Electronics - TV Accessories
  { id: uuid(), externalId: 'mount-full-motion', name: 'Full-Motion TV Wall Mount', category: 'TV Accessories', subcategory: 'Mounts', price: 49.99, tags: ['mount', 'wall-mount', 'tv'] },
  { id: uuid(), externalId: 'hdmi-cable-8k', name: 'Ultra HD 8K HDMI Cable 6ft', category: 'TV Accessories', subcategory: 'Cables', price: 19.99, tags: ['hdmi', 'cable', '8k'] },
  { id: uuid(), externalId: 'soundbar-samsung', name: 'Samsung Soundbar with Subwoofer', category: 'Audio', subcategory: 'Soundbars', price: 299.99, tags: ['samsung', 'soundbar', 'audio'] },

  // Gaming
  { id: uuid(), externalId: 'ps5-console', name: 'PlayStation 5 Console', category: 'Gaming', subcategory: 'Consoles', price: 499.99, tags: ['ps5', 'playstation', 'console'] },
  { id: uuid(), externalId: 'ps5-controller', name: 'PS5 DualSense Controller', category: 'Gaming', subcategory: 'Controllers', price: 69.99, tags: ['ps5', 'controller'] },
  { id: uuid(), externalId: 'gaming-headset', name: 'SteelSeries Gaming Headset', category: 'Gaming', subcategory: 'Headsets', price: 149.99, tags: ['headset', 'gaming', 'steelseries'] },

  // Phones
  { id: uuid(), externalId: 'iphone-15-pro', name: 'iPhone 15 Pro', category: 'Phones', subcategory: 'Smartphones', price: 999.99, tags: ['iphone', 'apple', 'smartphone'] },
  { id: uuid(), externalId: 'phone-case-leather', name: 'Leather Phone Case for iPhone', category: 'Phone Accessories', subcategory: 'Cases', price: 49.99, tags: ['case', 'leather', 'iphone'] },
  { id: uuid(), externalId: 'screen-protector', name: 'Tempered Glass Screen Protector', category: 'Phone Accessories', subcategory: 'Protection', price: 12.99, tags: ['screen-protector', 'glass'] },
  { id: uuid(), externalId: 'airpods-pro', name: 'AirPods Pro 2nd Gen', category: 'Audio', subcategory: 'Earbuds', price: 249.99, tags: ['airpods', 'apple', 'earbuds'] },

  // Home & Kitchen
  { id: uuid(), externalId: 'coffee-maker', name: 'Breville Espresso Machine', category: 'Kitchen', subcategory: 'Coffee', price: 699.99, tags: ['coffee', 'espresso', 'breville'] },
  { id: uuid(), externalId: 'coffee-beans', name: 'Premium Espresso Beans 2lb', category: 'Kitchen', subcategory: 'Coffee Supplies', price: 24.99, tags: ['coffee', 'beans', 'espresso'] },
  { id: uuid(), externalId: 'coffee-grinder', name: 'Burr Coffee Grinder', category: 'Kitchen', subcategory: 'Coffee', price: 89.99, tags: ['coffee', 'grinder'] },

  // Fitness
  { id: uuid(), externalId: 'treadmill-nordictrack', name: 'NordicTrack T6.5 Treadmill', category: 'Fitness', subcategory: 'Cardio', price: 649.99, tags: ['treadmill', 'nordictrack', 'cardio'] },
  { id: uuid(), externalId: 'yoga-mat', name: 'Premium Yoga Mat', category: 'Fitness', subcategory: 'Yoga', price: 39.99, tags: ['yoga', 'mat'] },
  { id: uuid(), externalId: 'fitness-tracker', name: 'Fitbit Charge 6', category: 'Wearables', subcategory: 'Fitness Trackers', price: 159.99, tags: ['fitbit', 'tracker', 'fitness'] },
  { id: uuid(), externalId: 'protein-powder', name: 'Whey Protein Powder 5lb', category: 'Supplements', subcategory: 'Protein', price: 54.99, tags: ['protein', 'whey', 'fitness'] },
];

const insertProduct = db.prepare(`
  INSERT OR IGNORE INTO products (id, external_id, name, category, subcategory, price, tags)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);

for (const p of products) {
  insertProduct.run(p.id, p.externalId, p.name, p.category, p.subcategory, p.price, JSON.stringify(p.tags));
}
console.log(`  Created ${products.length} products`);

// ============================================================================
// 2. Product & Category Relationships (The Complementary Graph)
// ============================================================================
console.log('Creating complementary relationships...');

const categoryRelationships = [
  // TV purchases lead to accessories, audio, gaming
  { source: 'Electronics', target: 'TV Accessories', type: 'complementary', strength: 0.9 },
  { source: 'Electronics', target: 'Audio', type: 'complementary', strength: 0.8 },
  { source: 'Electronics', target: 'Gaming', type: 'complementary', strength: 0.6 },

  // Phone purchases lead to accessories, audio
  { source: 'Phones', target: 'Phone Accessories', type: 'complementary', strength: 0.95 },
  { source: 'Phones', target: 'Audio', type: 'complementary', strength: 0.7 },
  { source: 'Phones', target: 'Wearables', type: 'complementary', strength: 0.5 },

  // Gaming leads to more gaming accessories
  { source: 'Gaming', target: 'Audio', type: 'complementary', strength: 0.6 },
  { source: 'Gaming', target: 'Electronics', type: 'complementary', strength: 0.4 },

  // Kitchen purchases
  { source: 'Kitchen', target: 'Kitchen', type: 'consumable', strength: 0.3 }, // Exception: consumables in same category are fine

  // Fitness leads to supplements, wearables
  { source: 'Fitness', target: 'Supplements', type: 'complementary', strength: 0.85 },
  { source: 'Fitness', target: 'Wearables', type: 'complementary', strength: 0.7 },
  { source: 'Fitness', target: 'Fitness', type: 'accessory', strength: 0.4 }, // Yoga mat for treadmill buyer
];

const insertCatRel = db.prepare(`
  INSERT OR REPLACE INTO category_relationships (source_category, target_category, relationship_type, strength, co_purchase_count, updated_at)
  VALUES (?, ?, ?, ?, ?, datetime('now'))
`);

for (const rel of categoryRelationships) {
  insertCatRel.run(rel.source, rel.target, rel.type, rel.strength, Math.floor(Math.random() * 100) + 10);
}

// Product-level relationships
const tvProduct = products.find(p => p.externalId === 'tv-samsung-65')!;
const mountProduct = products.find(p => p.externalId === 'mount-full-motion')!;
const hdmiProduct = products.find(p => p.externalId === 'hdmi-cable-8k')!;
const soundbarProduct = products.find(p => p.externalId === 'soundbar-samsung')!;
const ps5Product = products.find(p => p.externalId === 'ps5-console')!;
const ps5Controller = products.find(p => p.externalId === 'ps5-controller')!;
const iphoneProduct = products.find(p => p.externalId === 'iphone-15-pro')!;
const phoneCaseProduct = products.find(p => p.externalId === 'phone-case-leather')!;
const screenProtector = products.find(p => p.externalId === 'screen-protector')!;

const insertProdRel = db.prepare(`
  INSERT OR REPLACE INTO product_relationships (source_product_id, target_product_id, relationship_type, strength, source)
  VALUES (?, ?, ?, ?, 'manual')
`);

insertProdRel.run(tvProduct.id, mountProduct.id, 'complementary', 0.95);
insertProdRel.run(tvProduct.id, hdmiProduct.id, 'accessory', 0.9);
insertProdRel.run(tvProduct.id, soundbarProduct.id, 'complementary', 0.85);
insertProdRel.run(tvProduct.id, ps5Product.id, 'complementary', 0.6);
insertProdRel.run(ps5Product.id, ps5Controller.id, 'accessory', 0.95);
insertProdRel.run(iphoneProduct.id, phoneCaseProduct.id, 'accessory', 0.95);
insertProdRel.run(iphoneProduct.id, screenProtector.id, 'accessory', 0.9);

console.log(`  Created ${categoryRelationships.length} category relationships`);
console.log(`  Created 7 product relationships`);

// ============================================================================
// 3. Users
// ============================================================================
console.log('Creating users...');

const users = [
  { id: uuid(), externalId: 'user-alice', email: 'alice@example.com' },
  { id: uuid(), externalId: 'user-bob', email: 'bob@example.com' },
  { id: uuid(), externalId: 'user-carol', email: 'carol@example.com' },
  { id: uuid(), externalId: 'user-dave', email: 'dave@example.com' },
  { id: uuid(), externalId: 'user-eve', email: 'eve@example.com' },
];

const insertUser = db.prepare(`
  INSERT OR IGNORE INTO users (id, external_id, email, metadata, created_at, updated_at)
  VALUES (?, ?, ?, '{}', datetime('now'), datetime('now'))
`);

for (const u of users) {
  insertUser.run(u.id, u.externalId, u.email);
}
console.log(`  Created ${users.length} users`);

// ============================================================================
// 4. Purchase History (triggers suppression + interest computation)
// ============================================================================
console.log('Recording purchases...');

const alice = users[0];
const bob = users[1];
const carol = users[2];
const dave = users[3];
const eve = users[4];

// Alice just bought a TV -> should NOT see TV ads, SHOULD see mount/HDMI/soundbar ads
profiler.recordPurchase(alice.id, tvProduct.id, tvProduct.name, tvProduct.category, tvProduct.subcategory, tvProduct.price, 1, 'seed');
console.log(`  Alice bought: ${tvProduct.name} (category suppressed: ${tvProduct.category})`);

// Bob just bought an iPhone -> should NOT see phone ads, SHOULD see case/protector/airpods ads
profiler.recordPurchase(bob.id, iphoneProduct.id, iphoneProduct.name, iphoneProduct.category, iphoneProduct.subcategory, iphoneProduct.price, 1, 'seed');
console.log(`  Bob bought: ${iphoneProduct.name} (category suppressed: ${iphoneProduct.category})`);

// Carol bought a PS5 and is searching for gaming accessories
profiler.recordPurchase(carol.id, ps5Product.id, ps5Product.name, ps5Product.category, ps5Product.subcategory, ps5Product.price, 1, 'seed');
profiler.recordSearch(carol.id, 'gaming headset wireless', 'Audio', undefined, 'seed');
profiler.recordSearch(carol.id, 'best ps5 controller', 'Gaming', undefined, 'seed');
console.log(`  Carol bought: ${ps5Product.name} + searched for gaming headsets`);

// Dave bought a coffee machine -> should see beans, grinder ads
const coffeeProduct = products.find(p => p.externalId === 'coffee-maker')!;
profiler.recordPurchase(dave.id, coffeeProduct.id, coffeeProduct.name, coffeeProduct.category, coffeeProduct.subcategory, coffeeProduct.price, 1, 'seed');
console.log(`  Dave bought: ${coffeeProduct.name} (should see: beans, grinder)`);

// Eve is a fitness buyer
const treadmill = products.find(p => p.externalId === 'treadmill-nordictrack')!;
profiler.recordPurchase(eve.id, treadmill.id, treadmill.name, treadmill.category, treadmill.subcategory, treadmill.price, 1, 'seed');
profiler.recordSearch(eve.id, 'protein powder whey', 'Supplements', undefined, 'seed');
profiler.recordSearch(eve.id, 'fitness tracker waterproof', 'Wearables', undefined, 'seed');
console.log(`  Eve bought: ${treadmill.name} + searching for supplements`);

// ============================================================================
// 5. Campaigns & Ads
// ============================================================================
console.log('Creating campaigns and ads...');

const campaigns = [
  { id: uuid(), name: 'TV Accessories Spring Sale', advertiserId: 'adv-electronics-hub', budget: 5000, dailyBudgetCap: 500 },
  { id: uuid(), name: 'Phone Accessories Bundle', advertiserId: 'adv-mobile-world', budget: 3000, dailyBudgetCap: 300 },
  { id: uuid(), name: 'Gaming Gear Promo', advertiserId: 'adv-gamer-zone', budget: 4000, dailyBudgetCap: 400 },
  { id: uuid(), name: 'Kitchen Essentials', advertiserId: 'adv-home-kitchen', budget: 2000, dailyBudgetCap: 200 },
  { id: uuid(), name: 'Fitness & Wellness', advertiserId: 'adv-fit-life', budget: 2500, dailyBudgetCap: 250 },
  { id: uuid(), name: 'More TVs Campaign', advertiserId: 'adv-tv-direct', budget: 3000, dailyBudgetCap: 300 },
];

const insertCampaign = db.prepare(`
  INSERT INTO campaigns (id, name, advertiser_id, budget, spent, daily_budget_cap, start_date, end_date, targeting_rules, active)
  VALUES (?, ?, ?, ?, 0, ?, datetime('now', '-1 day'), datetime('now', '+30 days'), '[]', 1)
`);

for (const c of campaigns) {
  insertCampaign.run(c.id, c.name, c.advertiserId, c.budget, c.dailyBudgetCap);
}

const ads = [
  // TV Accessories ads (should be shown to TV buyers)
  { campaignId: campaigns[0].id, title: 'Premium TV Wall Mount - 50% Off', description: 'Full-motion wall mount fits 32-75 inch TVs', targetUrl: 'https://example.com/mount', targetCategories: ['TV Accessories'], bid: 2.5 },
  { campaignId: campaigns[0].id, title: 'Ultra HD HDMI 2.1 Cable', description: 'Get the best picture quality with 8K support', targetUrl: 'https://example.com/hdmi', targetCategories: ['TV Accessories'], bid: 1.5 },
  { campaignId: campaigns[0].id, title: 'Premium Soundbar System', description: 'Transform your TV audio experience', targetUrl: 'https://example.com/soundbar', targetCategories: ['Audio'], bid: 3.0 },

  // Phone Accessories ads (should be shown to phone buyers)
  { campaignId: campaigns[1].id, title: 'Genuine Leather iPhone Case', description: 'Premium protection for your new iPhone', targetUrl: 'https://example.com/case', targetCategories: ['Phone Accessories'], bid: 2.0 },
  { campaignId: campaigns[1].id, title: 'AirPods Pro - Free Engraving', description: 'Perfect companion for your iPhone', targetUrl: 'https://example.com/airpods', targetCategories: ['Audio'], bid: 3.5 },
  { campaignId: campaigns[1].id, title: 'Screen Protector Bundle', description: '3-pack tempered glass for complete protection', targetUrl: 'https://example.com/protector', targetCategories: ['Phone Accessories'], bid: 1.0 },

  // Gaming ads
  { campaignId: campaigns[2].id, title: 'Pro Gaming Headset', description: 'Wireless 7.1 surround sound gaming headset', targetUrl: 'https://example.com/headset', targetCategories: ['Audio', 'Gaming'], bid: 2.5 },
  { campaignId: campaigns[2].id, title: 'Extra PS5 Controller', description: 'DualSense controller in all colors', targetUrl: 'https://example.com/controller', targetCategories: ['Gaming'], bid: 2.0 },

  // Kitchen ads
  { campaignId: campaigns[3].id, title: 'Premium Espresso Beans', description: 'Fresh roasted beans for your new machine', targetUrl: 'https://example.com/beans', targetCategories: ['Kitchen'], bid: 1.5 },
  { campaignId: campaigns[3].id, title: 'Burr Coffee Grinder', description: 'Get the perfect grind every time', targetUrl: 'https://example.com/grinder', targetCategories: ['Kitchen'], bid: 2.0 },

  // Fitness ads
  { campaignId: campaigns[4].id, title: 'Whey Protein - Free Shaker', description: 'Fuel your workouts with premium protein', targetUrl: 'https://example.com/protein', targetCategories: ['Supplements'], bid: 2.0 },
  { campaignId: campaigns[4].id, title: 'Fitbit Charge 6', description: 'Track every workout, step, and heartbeat', targetUrl: 'https://example.com/fitbit', targetCategories: ['Wearables'], bid: 2.5 },
  { campaignId: campaigns[4].id, title: 'Premium Yoga Mat', description: 'Non-slip mat for yoga and stretching', targetUrl: 'https://example.com/yoga', targetCategories: ['Fitness'], bid: 1.0 },

  // THE BAD ADS: Same-category ads that SHOULD be suppressed
  { campaignId: campaigns[5].id, title: 'LG 55" OLED TV - Best Deal!', description: 'Upgrade to OLED for stunning picture quality', targetUrl: 'https://example.com/lg-tv', targetCategories: ['Electronics'], bid: 5.0 },
  { campaignId: campaigns[5].id, title: 'Sony 75" Bravia TV', description: 'The biggest, best TV on the market', targetUrl: 'https://example.com/sony-tv', targetCategories: ['Electronics'], bid: 4.0 },
];

const insertAd = db.prepare(`
  INSERT INTO ads (id, campaign_id, product_id, title, description, image_url, target_url, target_categories, bid, metadata, active)
  VALUES (?, ?, NULL, ?, ?, NULL, ?, ?, ?, '{}', 1)
`);

for (const ad of ads) {
  insertAd.run(uuid(), ad.campaignId, ad.title, ad.description, ad.targetUrl, JSON.stringify(ad.targetCategories), ad.bid);
}

console.log(`  Created ${campaigns.length} campaigns with ${ads.length} ads`);

// ============================================================================
// 6. Demo: Show what recommendations each user would get
// ============================================================================
console.log('\n' + '='.repeat(70));
console.log('DEMO: Recommendation Results');
console.log('='.repeat(70));

import { AdRanker } from '../ranking/ranker';
const ranker = new AdRanker(0.3);

for (const user of users) {
  const profile = profiler.buildProfile(user.id);
  const result = ranker.rankAndPush(user.id, 5);

  console.log(`\n--- ${user.email} ---`);
  console.log(`  Suppressed categories: [${profile.suppressedCategories.map(s => s.category).join(', ')}]`);
  console.log(`  Top interests: [${profile.interests.sort((a, b) => b.score - a.score).slice(0, 3).map(i => `${i.category}(${i.score})`).join(', ')}]`);
  console.log(`  Recommended ads:`);

  for (const ranked of result.ranked) {
    const categories = JSON.parse(ranked.ad.targetCategories as any);
    const status = ranked.suppressionPenalty > 0.5 ? 'SUPPRESSED' : ranked.score >= 0.3 ? 'PUSHED' : 'ranked';
    console.log(`    [${status}] Score: ${ranked.score.toFixed(4)} | "${ranked.ad.title}" (${categories.join(', ')}) - ${ranked.reason}`);
  }
}

console.log('\n' + '='.repeat(70));
console.log('Seed complete! Start the server with: npm run dev');
console.log('Dashboard at: http://localhost:3000/dashboard');
console.log('='.repeat(70));
