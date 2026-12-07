import { stripe, PLANS } from './stripeService.js';
import { logger } from './logger.js';

// ── Intro pricing on Stripe ──────────────────────────────────────────────────
// Every Stripe Price holds the RENEWAL amount (Pro annual = $780/yr, Team
// monthly = $79/seat). The first month / first year is cheaper through a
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

// Refuse to sell through a Price whose amount isn't what the page advertises.
// Without this, forgetting to swap an old env var (e.g. the old $624/yr Pro
// annual Price) would stack the intro coupon on an already-discounted price.
const priceCache = new Map(); // priceId -> { ok, at }
const PRICE_CACHE_MS = 10 * 60 * 1000;

export async function assertPriceMatches(priceId, planKey, billing) {
  const cached = priceCache.get(priceId);
  if (cached && Date.now() - cached.at < PRICE_CACHE_MS) {
    if (cached.ok) return cached.price;
    throw new Error('PRICE_MISMATCH');
  }
  const price = await stripe.prices.retrieve(priceId);
  const expected = renewalUnitAmountCents(planKey, billing);
  const expectedInterval = billing === 'annual' ? 'year' : 'month';
  const ok = price.active !== false
    && price.unit_amount === expected
    && price.recurring?.interval === expectedInterval
    && (price.recurring?.interval_count ?? 1) === 1;
  priceCache.set(priceId, { ok, at: Date.now(), price });
  if (!ok) {
    logger.error('stripe price does not match plan config', {
      priceId, planKey, billing, expectedCents: expected, expectedInterval,
      actualCents: price.unit_amount, actualInterval: price.recurring?.interval, active: price.active,
    });
    throw new Error('PRICE_MISMATCH');
  }
  return price;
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
