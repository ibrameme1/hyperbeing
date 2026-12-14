import { stripe, PLANS, SAAS_TAX_CODE } from './stripeService.js';
import { logger } from './logger.js';
import { getDb } from '../database.js';

// ── Intro pricing on Stripe ──────────────────────────────────────────────────
// Every inline Stripe price is the RENEWAL amount (Pro annual = $780/yr, Team
// monthly = $119/seat). The first month / first year is cheaper through a
// one-time (`duration: 'once'`) amount-off coupon added at checkout. Stripe
// Checkout then shows the discount and the amount of the next charge by itself,
// and the second invoice is the full price with no code to run.
//
// Coupons have deterministic ids (plan, billing, amount), so each amount is
// created once and reused. No coupon setup in the Stripe dashboard is needed.

const usd = (n) => '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });

// Amount the Stripe Price must charge per unit, in cents.
export function renewalUnitAmountCents(planKey, billing) {
  const plan = PLANS[planKey];
  if (!plan) return null;
  if (billing === 'annual') return plan.annualRenewalMonthly == null ? null : plan.annualRenewalMonthly * 12 * 100;
  return plan.price * 100;
}

// Total one-time discount on the first invoice, in cents (0 = no intro offer).
export function introDiscountCents(planKey, billing, seats = 1) {
  const plan = PLANS[planKey];
  if (!plan) return 0;
  const perUnit = billing === 'annual'
    ? (plan.annualPrice == null ? 0 : (plan.annualRenewalMonthly - plan.annualPrice) * 12)
    : plan.price - plan.firstMonthPrice;
  return Math.max(0, Math.round(perUnit * 100)) * seats;
}

// The sentence shown next to Stripe Checkout's Pay button (custom_text.submit),
// so the renewal price is disclosed right where the customer agrees to pay.
// Also reused in the confirmation email. Max 1200 chars (Stripe limit).
export function renewalTerms(planKey, billing, seats = 1, { intro = true } = {}) {
  const plan = PLANS[planKey];
  const annual = billing === 'annual';
  const unitRenewal = renewalUnitAmountCents(planKey, billing) / 100;
  const renewalTotal = unitRenewal * seats;
  const seatsNote = (perUnit) => (plan.perSeat ? ` (${seats} seat${seats === 1 ? '' : 's'} × ${usd(perUnit)})` : '');
  const discount = intro ? introDiscountCents(planKey, billing, seats) / 100 : 0;
  const cancel = 'Cancel anytime in your billing settings; cancellation takes effect at the end of the period you have paid for.';

  if (discount > 0) {
    const firstTotal = renewalTotal - discount;
    const firstUnit = firstTotal / seats;
    return annual
      ? `Your first year is ${usd(firstTotal)}${seatsNote(firstUnit)}. After that, your subscription renews automatically every year at ${usd(renewalTotal)}${seatsNote(unitRenewal)} until you cancel. ${cancel}`
      : `Your first month is ${usd(firstTotal)}${seatsNote(firstUnit)}. From your second month, your subscription renews automatically every month at ${usd(renewalTotal)}${seatsNote(unitRenewal)} until you cancel. ${cancel}`;
  }
  return `Your subscription renews automatically every ${annual ? 'year' : 'month'} at ${usd(renewalTotal)}${seatsNote(unitRenewal)} until you cancel. ${cancel}`;
}

// One Stripe product per plan, created on first use with a fixed id
// (hb_pro, hb_team, …), so nothing is set up in the dashboard, revenue reports
// group by plan, and a subscription switched to another plan shows that plan's
// name. Returns null if it can't be read or created (the caller then lets
// Checkout create the product inline).
const productCache = new Map();
export async function planProductId(planKey) {
  if (productCache.has(planKey)) return productCache.get(planKey);
  const plan = PLANS[planKey];
  if (!plan) return null;
  const id = `hb_${planKey}`;
  try {
    let product;
    try {
      product = await stripe.products.retrieve(id);
      if (product.active === false) product = await stripe.products.update(id, { active: true });
    } catch (err) {
      if (err?.code !== 'resource_missing' && err?.statusCode !== 404) throw err;
      try {
        product = await stripe.products.create({
          id, name: `HyperBeing ${plan.name}`, tax_code: process.env.STRIPE_TAX_CODE || SAAS_TAX_CODE,
          metadata: { planKey, ...(plan.perSeat && { per_seat: 'true' }) },
        });
      } catch (createErr) {
        if (createErr?.code !== 'resource_already_exists') throw createErr;
        product = await stripe.products.retrieve(id);
      }
    }
    productCache.set(planKey, product.id);
    return product.id;
  } catch (err) {
    logger.warn('stripe plan product unavailable, using inline product', { planKey, errorMessage: err.message });
    return null;
  }
}

// Find or create the one-time coupon for this intro discount.
export async function introCoupon(planKey, billing, seats, currency = 'usd') {
  const cents = introDiscountCents(planKey, billing, seats);
  if (cents <= 0) return null;
  const id = `hb-intro-${planKey}-${billing}-${cents}-${currency}`;
  try {
    return await stripe.coupons.retrieve(id);
  } catch (err) {
    if (err?.code !== 'resource_missing' && err?.statusCode !== 404) throw err;
  }
  const name = `${PLANS[planKey].name} ${billing === 'annual' ? 'first-year' : 'first-month'} price`.slice(0, 40);
  try {
    return await stripe.coupons.create({ id, amount_off: cents, currency, duration: 'once', name });
  } catch (err) {
    // Two checkouts racing to create the same coupon: the other one won.
    if (err?.code === 'resource_already_exists') return stripe.coupons.retrieve(id);
    throw err;
  }
}

// ── Stripe API-version tolerance ─────────────────────────────────────────────
// The SDK isn't pinned and webhook payloads follow the endpoint's API version.
// Newer versions moved invoice.subscription under parent.subscription_details
// and current_period_end onto the subscription items. Read both shapes.

export function invoiceSubscriptionId(invoice) {
  const s = invoice?.subscription ?? invoice?.parent?.subscription_details?.subscription ?? null;
  return typeof s === 'object' && s ? s.id : s;
}

export function subscriptionPeriodEndIso(stripeSub) {
  const unix = stripeSub?.current_period_end ?? stripeSub?.items?.data?.[0]?.current_period_end;
  return unix ? new Date(unix * 1000).toISOString() : null;
}

// Stripe customer for a user. A stored id can belong to another Stripe account
// or the other mode (test/live): Stripe then says "No such customer", so mint a
// fresh one (same recovery as personal checkout in billing.js).
export async function ensureStripeCustomer(userId, sub, user) {
  let customerId = sub.stripe_customer_id;
  if (customerId) {
    try {
      const existing = await stripe.customers.retrieve(customerId);
      if (existing?.deleted) customerId = null;
    } catch (err) {
      if (err?.statusCode !== 404 && err?.code !== 'resource_missing') throw err;
      logger.warn('replacing stale stripe customer id on checkout', { userId, customerId });
      customerId = null;
    }
  }
  if (!customerId) {
    const customer = await stripe.customers.create({ email: user?.email || undefined, name: user?.name, metadata: { userId } });
    customerId = customer.id;
    getDb().prepare('UPDATE subscriptions SET stripe_customer_id = ? WHERE user_id = ?').run(customerId, userId);
  }
  return customerId;
}

// Customer-portal configuration, defined in code like the prices (no dashboard
// setup, same in test and live). Card updates, invoices, billing details and
// cancel-at-period-end; NO plan or quantity switching: plan changes go through
// /billing/checkout and seat changes through /team, which keep credits in sync.
// Found by metadata on later calls, created once otherwise.
let portalConfigId = null;
const PORTAL_VERSION = '1';
export async function portalConfigurationId() {
  if (portalConfigId) return portalConfigId;
  try {
    const list = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
    const mine = list.data.find((c) => c.metadata?.hb_portal === PORTAL_VERSION);
    if (mine) return (portalConfigId = mine.id);
    const site = process.env.FRONTEND_URL || 'https://www.hyperbeing.co';
    const created = await stripe.billingPortal.configurations.create({
      name: 'HyperBeing billing',
      metadata: { hb_portal: PORTAL_VERSION },
      business_profile: { privacy_policy_url: `${site}/privacy`, terms_of_service_url: `${site}/terms` },
      default_return_url: `${site}/dashboard`,
      features: {
        payment_method_update: { enabled: true },
        invoice_history: { enabled: true },
        customer_update: { enabled: true, allowed_updates: ['email', 'name', 'address', 'tax_id'] },
        subscription_cancel: {
          enabled: true, mode: 'at_period_end',
          cancellation_reason: { enabled: true, options: ['too_expensive', 'missing_features', 'unused', 'switched_service', 'low_quality', 'other'] },
        },
        subscription_update: { enabled: false },
      },
    });
    logger.info('created stripe portal configuration', { id: created.id });
    return (portalConfigId = created.id);
  } catch (err) {
    // Fall back to the account's default configuration (if it has one).
    logger.warn('stripe portal configuration unavailable', { errorMessage: err.message });
    return null;
  }
}
