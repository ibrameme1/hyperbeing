// Creates the Stripe products and prices the pricing page needs, in whichever
// Stripe mode STRIPE_SECRET_KEY points at (do test mode first), and prints the
// env lines to paste. Safe to re-run: it reuses every price that already
// exists with the right amount and never edits or archives anything.
//
//   node scripts/stripe-setup.js            # dry run: shows what it would do
//   node scripts/stripe-setup.js --apply    # creates what's missing
//
// Prices hold the RENEWAL amount (the intro discount is a one-time coupon the
// server creates at checkout). Amounts come from backend PLANS, so this script
// and checkout's price check can never disagree.
import 'dotenv/config';
import Stripe from 'stripe';

const { PLANS } = await import('../services/stripeService.js');
const { renewalUnitAmountCents } = await import('../services/stripePricing.js');

const key = process.env.STRIPE_SECRET_KEY;
if (!key) { console.error('Set STRIPE_SECRET_KEY first (sk_test_... for test mode).'); process.exit(1); }
const apply = process.argv.includes('--apply');
const stripe = new Stripe(key);
const mode = key.startsWith('sk_live_') ? 'LIVE' : 'TEST';

// env var -> [plan, billing]
const WANTED = [
  ['STRIPE_BASIC_PRICE_ID', 'basic', 'monthly'],
  ['STRIPE_PRO_PRICE_ID', 'pro', 'monthly'],
  ['STRIPE_PRO_ANNUAL_PRICE_ID', 'pro', 'annual'],
  ['STRIPE_ULTRA_T1_PRICE_ID', 'ultra1', 'monthly'],
  ['STRIPE_ULTRA_T1_ANNUAL_PRICE_ID', 'ultra1', 'annual'],
  ['STRIPE_ULTRA_T2_PRICE_ID', 'ultra2', 'monthly'],
  ['STRIPE_ULTRA_T2_ANNUAL_PRICE_ID', 'ultra2', 'annual'],
  ['STRIPE_ULTRA_T3_PRICE_ID', 'ultra3', 'monthly'],
  ['STRIPE_ULTRA_T3_ANNUAL_PRICE_ID', 'ultra3', 'annual'],
  ['STRIPE_ULTRA_T4_PRICE_ID', 'ultra4', 'monthly'],
  ['STRIPE_ULTRA_T4_ANNUAL_PRICE_ID', 'ultra4', 'annual'],
  ['STRIPE_TEAM_PRICE_ID', 'team', 'monthly'],
  ['STRIPE_TEAM_ANNUAL_PRICE_ID', 'team', 'annual'],
  ['STRIPE_SCALE_PRICE_ID', 'scale', 'monthly'],
  ['STRIPE_SCALE_ANNUAL_PRICE_ID', 'scale', 'annual'],
];

const usd = (c) => '$' + (c / 100).toLocaleString('en-US');
const products = new Map(); // plan -> product id

async function matches(priceId, cents, interval) {
  try {
    const p = await stripe.prices.retrieve(priceId);
    return p.active && p.unit_amount === cents && p.recurring?.interval === interval ? p : null;
  } catch { return null; }
}

// One product per plan. Reuse the product behind an existing price of that
// plan (so Pro's annual price lands on your current Pro product), else one we
// tagged earlier, else create it.
async function productFor(plan) {
  if (products.has(plan)) return products.get(plan);
  for (const [env, p] of WANTED) {
    if (p !== plan || !process.env[env]) continue;
    try {
      const price = await stripe.prices.retrieve(process.env[env]);
      products.set(plan, price.product);
      return price.product;
    } catch { /* stale id */ }
  }
  const found = await stripe.products.search({ query: `metadata['hb_plan']:'${plan}'` }).catch(() => ({ data: [] }));
  if (found.data[0]) { products.set(plan, found.data[0].id); return found.data[0].id; }
  const name = `HyperBeing ${PLANS[plan].name}`;
  if (!apply) { console.log(`  would create product "${name}"`); products.set(plan, `(new ${plan} product)`); return products.get(plan); }
  const prod = await stripe.products.create({ name, metadata: { hb_plan: plan } });
  console.log(`  created product "${name}" ${prod.id}`);
  products.set(plan, prod.id);
  return prod.id;
}

console.log(`Stripe ${mode} mode${apply ? '' : ' (dry run, add --apply to create)'}\n`);
const out = [];
for (const [env, plan, billing] of WANTED) {
  const cents = renewalUnitAmountCents(plan, billing);
  const interval = billing === 'annual' ? 'year' : 'month';
  const label = `${PLANS[plan].name} ${billing}: ${usd(cents)}/${interval}${PLANS[plan].perSeat ? ' per seat' : ''}`;

  const current = process.env[env] && await matches(process.env[env], cents, interval);
  if (current) { console.log(`ok      ${label}  (${env} already correct)`); out.push(`${env}=${current.id}`); continue; }

  const lookup = `hb_${plan}_${billing}_${cents}`;
  const byLookup = (await stripe.prices.list({ lookup_keys: [lookup], active: true })).data[0];
  if (byLookup) { console.log(`reuse   ${label}  ${byLookup.id}`); out.push(`${env}=${byLookup.id}`); continue; }

  const product = await productFor(plan);
  if (!apply) {
    console.log(`create  ${label}${process.env[env] ? `  (current ${env} has the wrong amount)` : ''}`);
    out.push(`${env}=<created with --apply>`);
    continue;
  }
  const price = await stripe.prices.create({
    product, currency: 'usd', unit_amount: cents, recurring: { interval },
    lookup_key: lookup, nickname: label, metadata: { hb_plan: plan, hb_billing: billing },
  });
  console.log(`created ${label}  ${price.id}`);
  out.push(`${env}=${price.id}`);
}

console.log('\nPaste into backend/.env (local) or Railway variables, and REMOVE STRIPE_BASIC_ANNUAL_PRICE_ID:\n');
console.log(out.join('\n'));
if (!apply) console.log('\nNothing was created. Re-run with --apply.');
process.exit(0);
