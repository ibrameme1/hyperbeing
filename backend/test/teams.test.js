import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { v4 as uuid } from 'uuid';
import express from 'express';
import jwt from 'jsonwebtoken';

// Throwaway DB before database.js loads. No STRIPE_SECRET_KEY / RESEND_API_KEY:
// Stripe reads fail (caught by the code under test) and emails are no-ops.
process.env.DB_PATH = path.join(mkdtempSync(path.join(tmpdir(), 'hb-team-')), 'test.db');
process.env.JWT_SECRET = 'test-secret';
process.env.ADMIN_EMAILS = 'admin@test.local';
delete process.env.STRIPE_SECRET_KEY;
delete process.env.RESEND_API_KEY;

const { initDatabase, getDb } = await import('../database.js');
const { getOrCreateSubscription, PLANS } = await import('../services/stripeService.js');
const { renewalTerms, introDiscountCents, renewalUnitAmountCents, invoiceSubscriptionId, subscriptionPeriodEndIso } = await import('../services/stripePricing.js');
const { createTeamFromCheckout, handleTeamStripeEvent, seatsUsed, getTeam, newInviteToken } = await import('../services/teamService.js');
const { PLAN_CREDITS, BUSINESS_PLANS } = await import('../config/credits.js');
const { default: teamRoutes } = await import('../routes/teams.js');

function createUser(email = `${uuid()}@test.local`, name = 'Test User') {
  const id = uuid();
  getDb().prepare('INSERT INTO users (id, name, email) VALUES (?, ?, ?)').run(id, name, email);
  return id;
}

let server; let base;
beforeAll(async () => {
  initDatabase();
  const app = express();
  app.use(express.json());
  app.use('/api/teams', teamRoutes);
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}/api/teams`;
});
afterAll(() => server?.close());

async function call(userId, method, url, body) {
  const headers = { 'content-type': 'application/json' };
  if (userId) headers.authorization = `Bearer ${jwt.sign({ userId }, process.env.JWT_SECRET)}`;
  const res = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json() };
}

// A paid team as the checkout webhook would create it.
let subCounter = 0;
async function makeTeam({ plan = 'team', seats = 5, billing = 'monthly' } = {}) {
  const ownerId = createUser(`owner-${uuid()}@test.local`, 'Olive Owner');
  const subId = `sub_test_${++subCounter}`;
  const team = await createTeamFromCheckout({
    id: `cs_${subCounter}`, subscription: subId, customer: 'cus_test',
    metadata: { kind: 'team', userId: ownerId, plan, billing, seats: String(seats), introApplied: '1' },
  });
  return { ownerId, subId, team };
}

// ── Pricing math ──────────────────────────────────────────────────────────────

describe('intro pricing', () => {
  it('Stripe renewal amounts match the advertised renewal prices', () => {
    expect(renewalUnitAmountCents('basic', 'monthly')).toBe(2500);
    expect(renewalUnitAmountCents('basic', 'annual')).toBeNull(); // monthly only
    expect(renewalUnitAmountCents('pro', 'annual')).toBe(78000);
    expect(renewalUnitAmountCents('ultra4', 'annual')).toBe(299 * 12 * 100);
    expect(renewalUnitAmountCents('team', 'monthly')).toBe(11900);
    expect(renewalUnitAmountCents('team', 'annual')).toBe(108000);
    expect(renewalUnitAmountCents('scale', 'monthly')).toBe(43000);
    expect(renewalUnitAmountCents('scale', 'annual')).toBe(288000);
  });

  it('the one-time discount lands the first invoice on the advertised price', () => {
    expect(introDiscountCents('pro', 'monthly')).toBe(0);
    expect(78000 - introDiscountCents('pro', 'annual')).toBe(52 * 12 * 100);
    expect(introDiscountCents('basic', 'monthly')).toBe(0);
    // Team: $90 first month, $68/mo first year; Scale: $240, $160/mo.
    expect(11900 * 5 - introDiscountCents('team', 'monthly', 5)).toBe(90 * 5 * 100);
    expect(108000 * 5 - introDiscountCents('team', 'annual', 5)).toBe(68 * 12 * 5 * 100);
    expect(43000 * 7 - introDiscountCents('scale', 'monthly', 7)).toBe(240 * 7 * 100);
    expect(288000 * 7 - introDiscountCents('scale', 'annual', 7)).toBe(160 * 12 * 7 * 100);
    for (const k of ['ultra1', 'ultra2', 'ultra3', 'ultra4']) {
      expect(renewalUnitAmountCents(k, 'annual') - introDiscountCents(k, 'annual')).toBe(PLANS[k].annualPrice * 12 * 100);
    }
  });

  it('inline Stripe prices charge the renewal amount', async () => {
    const { planPriceData } = await import('../services/stripeService.js');
    expect(planPriceData('pro', true)).toMatchObject({ unit_amount: 78000, recurring: { interval: 'year' } });
    expect(planPriceData('basic', true)).toBeNull(); // monthly only
    expect(planPriceData('basic', false).unit_amount).toBe(2500);
    expect(planPriceData('team', false, { productId: 'hb_team' })).toEqual({ currency: 'usd', unit_amount: 11900, recurring: { interval: 'month' }, product: 'hb_team' });
    expect(planPriceData('scale', true).unit_amount).toBe(288000);
    expect(planPriceData('ultra4', true).unit_amount).toBe(299 * 12 * 100);
    expect(planPriceData('pro', false).product_data.tax_code).toBeTruthy();
  });

  it('checkout text discloses first-period and renewal amounts', () => {
    expect(renewalTerms('pro', 'annual')).toMatch(/first year is \$624\..*every year at \$780/);
    expect(renewalTerms('team', 'monthly', 5)).toMatch(/first month is \$450 \(5 seats × \$90\).*every month at \$595 \(5 seats × \$119\)/);
    expect(renewalTerms('scale', 'annual', 5)).toMatch(/first year is \$9,600 .*every year at \$14,400 \(5 seats × \$2,880\)/);
    expect(renewalTerms('pro', 'annual', 1, { intro: false })).toMatch(/^Your subscription renews automatically every year at \$780/);
    for (const k of Object.keys(PLANS).filter((p) => p !== 'free')) {
      expect(renewalTerms(k, 'monthly', BUSINESS_PLANS[k]?.minSeats || 1).length).toBeLessThanOrEqual(1200);
    }
  });

  it('reads Stripe payloads from old and new API versions', () => {
    expect(invoiceSubscriptionId({ subscription: 'sub_1' })).toBe('sub_1');
    expect(invoiceSubscriptionId({ parent: { subscription_details: { subscription: 'sub_2' } } })).toBe('sub_2');
    expect(subscriptionPeriodEndIso({ items: { data: [{ current_period_end: 1700000000 }] } })).toBe(new Date(1700000000 * 1000).toISOString());
  });

  it('business seats clear the margin floor the video prices assume', () => {
    expect(PLANS.team.annualPrice / PLAN_CREDITS.team).toBeGreaterThanOrEqual(0.0131);
    expect(PLANS.scale.annualPrice / PLAN_CREDITS.scale).toBeGreaterThanOrEqual(0.0131);
  });
});

// ── Team lifecycle ────────────────────────────────────────────────────────────

describe('team lifecycle', () => {
  it('checkout creates the team and gives the owner a seat (idempotently)', async () => {
    const { ownerId, subId, team } = await makeTeam({ seats: 5 });
    expect(team.plan).toBe('team');
    expect(team.seats).toBe(5);
    const sub = getOrCreateSubscription(ownerId);
    expect(sub.plan).toBe('team');
    expect(sub.team_id).toBe(team.id);
    expect(sub.credits_remaining).toBe(PLAN_CREDITS.team);
    expect(sub.intro_offer_used_at).toBeTruthy();
    expect(seatsUsed(team.id)).toBe(1);
    // Webhook + success page both firing: still one team.
    const again = await createTeamFromCheckout({ subscription: subId, metadata: { kind: 'team', userId: ownerId, plan: 'team', billing: 'monthly', seats: '5' } });
    expect(again.id).toBe(team.id);
    expect(getDb().prepare('SELECT COUNT(*) n FROM teams WHERE owner_user_id = ?').get(ownerId).n).toBe(1);
  });

  it('invite → join → remove updates seats, credits and statuses', async () => {
    const { ownerId, team } = await makeTeam({ seats: 2 });
    const email = `member-${uuid()}@test.local`;
    const memberId = createUser(email, 'Max Member');

    let r = await call(ownerId, 'POST', '/invites', { email });
    expect(r.status).toBe(201);
    expect(seatsUsed(team.id)).toBe(2);
    // Seats full: a third invite is refused.
    r = await call(ownerId, 'POST', '/invites', { email: 'third@test.local' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('NO_SEATS');

    // Someone else can't take the seat.
    const intruder = createUser();
    const invite = getDb().prepare("SELECT * FROM team_members WHERE email = ? AND team_id = ?").get(email, team.id);
    r = await call(intruder, 'POST', '/join', { invite_id: invite.id });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('WRONG_ACCOUNT');

    // The invitee sees it and accepts.
    r = await call(memberId, 'GET', '/me');
    expect(r.body.team).toBeNull();
    expect(r.body.invitations.map((i) => i.id)).toContain(invite.id);
    r = await call(memberId, 'POST', '/join', { invite_id: invite.id });
    expect(r.status).toBe(200);
    let msub = getOrCreateSubscription(memberId);
    expect(msub.plan).toBe('team');
    expect(msub.credits_remaining).toBe(PLAN_CREDITS.team);

    // Double click: no second grant.
    r = await call(memberId, 'POST', '/join', { invite_id: invite.id });
    expect(r.status).toBe(409);

    // Member can't buy a seat for another team or use owner routes.
    r = await call(memberId, 'POST', '/invites', { email: 'x@test.local' });
    expect(r.status).toBe(403);

    // Owner sees both seats; removing frees the seat and zeroes the credits.
    r = await call(ownerId, 'GET', '/me');
    expect(r.body.members.map((m) => m.status)).toEqual(['active', 'active']);
    const row = r.body.members.find((m) => m.email === email);
    r = await call(ownerId, 'DELETE', `/members/${row.id}`);
    expect(r.status).toBe(200);
    msub = getOrCreateSubscription(memberId);
    expect(msub.plan).toBe('free');
    expect(msub.team_id).toBeNull();
    expect(msub.credits_remaining).toBe(0);
    expect(seatsUsed(team.id)).toBe(1);
    // Ledger recorded both movements.
    const types = getDb().prepare('SELECT type FROM credit_transactions WHERE user_id = ? ORDER BY rowid').all(memberId).map((t) => t.type);
    expect(types).toEqual(['team_seat_granted', 'team_seat_revoked']);
  });

  it('join by emailed token works; expired tokens do not', async () => {
    const { ownerId, team } = await makeTeam({ seats: 3 });
    const email = `tok-${uuid()}@test.local`;
    const memberId = createUser(email);
    await call(ownerId, 'POST', '/invites', { email });
    const { token, hash } = newInviteToken();
    getDb().prepare("UPDATE team_members SET token_hash = ?, token_expires_at = ? WHERE email = ? AND team_id = ?")
      .run(hash, new Date(Date.now() - 1000).toISOString(), email, team.id);
    let r = await call(null, 'GET', `/invite/${token}`);
    expect(r.body.invite.problem).toMatch(/expired/);
    r = await call(memberId, 'POST', '/join', { token });
    expect(r.status).toBe(409);
    getDb().prepare("UPDATE team_members SET token_expires_at = ? WHERE token_hash = ?").run(new Date(Date.now() + 60000).toISOString(), hash);
    r = await call(memberId, 'POST', '/join', { token });
    expect(r.status).toBe(200);
    // A member leaves on their own.
    r = await call(memberId, 'POST', '/leave');
    expect(r.status).toBe(200);
    expect(getOrCreateSubscription(memberId).plan).toBe('free');
  });

  it('seat changes respect the plan minimum and seats in use', async () => {
    const { ownerId } = await makeTeam({ plan: 'scale', seats: 5 });
    const r = await call(ownerId, 'PATCH', '/seats', { seats: 4 });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/at least 5/);
  });

  it('payment failure → unpaid pauses every seat; paying restores them', async () => {
    const { ownerId, subId, team } = await makeTeam({ seats: 3 });
    const email = `pay-${uuid()}@test.local`;
    const memberId = createUser(email);
    await call(ownerId, 'POST', '/invites', { email });
    const inv = getDb().prepare("SELECT id FROM team_members WHERE email = ?").get(email);
    await call(memberId, 'POST', '/join', { invite_id: inv.id });

    await handleTeamStripeEvent({ type: 'invoice.payment_failed', data: { object: { subscription: subId, attempt_count: 1 } } });
    expect(getTeam(team.id).status).toBe('past_due');
    expect(getOrCreateSubscription(memberId).status).toBe('past_due');
    expect(getOrCreateSubscription(memberId).credits_remaining).toBe(PLAN_CREDITS.team); // grace period

    await handleTeamStripeEvent({ type: 'customer.subscription.updated', data: { object: { id: subId, status: 'unpaid', items: { data: [{ quantity: 3 }] } } } });
    expect(getTeam(team.id).status).toBe('suspended');
    expect(getOrCreateSubscription(memberId).credits_remaining).toBe(0);
    expect(getOrCreateSubscription(ownerId).credits_remaining).toBe(0);
    expect(seatsUsed(team.id)).toBe(2); // paused seats still belong to the team

    await handleTeamStripeEvent({ type: 'invoice.paid', data: { object: { subscription: subId, billing_reason: 'manual' } } });
    expect(getTeam(team.id).status).toBe('active');
    const m = getOrCreateSubscription(memberId);
    expect(m.plan).toBe('team');
    expect(m.credits_remaining).toBe(PLAN_CREDITS.team);
    expect(m.status).toBe('active');
  });

  it('subscription deleted releases every seat and closes invites', async () => {
    const { ownerId, subId, team } = await makeTeam({ seats: 4 });
    await call(ownerId, 'POST', '/invites', { email: `pending-${uuid()}@test.local` });
    const handled = await handleTeamStripeEvent({ type: 'customer.subscription.deleted', data: { object: { id: subId } } });
    expect(handled).toBe(true);
    expect(getTeam(team.id).status).toBe('cancelled');
    expect(seatsUsed(team.id)).toBe(0);
    const o = getOrCreateSubscription(ownerId);
    expect(o.plan).toBe('free');
    expect(o.team_id).toBeNull();
    // The owner can start a new team afterwards (no longer "on a team").
    const r = await call(ownerId, 'GET', '/me');
    expect(r.body.team).toBeNull();
  });

  it('monthly renewal refills every active seat', async () => {
    const { ownerId, subId } = await makeTeam({ seats: 2 });
    getDb().prepare('UPDATE subscriptions SET credits_remaining = 12 WHERE user_id = ?').run(ownerId);
    const end = Math.floor(Date.now() / 1000) + 30 * 86400;
    await handleTeamStripeEvent({ type: 'invoice.paid', data: { object: { subscription: subId, billing_reason: 'subscription_cycle', lines: { data: [{ period: { end } }] } } } });
    const o = getOrCreateSubscription(ownerId);
    expect(o.credits_remaining).toBe(PLAN_CREDITS.team);
    expect(o.credits_reset_date).toBe(new Date(end * 1000).toISOString());
  });

  it('personal-plan events are left to billing.js', async () => {
    expect(await handleTeamStripeEvent({ type: 'invoice.paid', data: { object: { subscription: 'sub_personal_x' } } })).toBe(false);
    expect(await handleTeamStripeEvent({ type: 'checkout.session.completed', data: { object: { metadata: { planKey: 'pro' } } } })).toBe(false);
  });
});
