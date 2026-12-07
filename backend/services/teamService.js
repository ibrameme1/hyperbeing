import crypto from 'crypto';
import { v4 as uuid } from 'uuid';
import { getDb } from '../database.js';
import { logger } from './logger.js';
import {
  stripe, PLANS, getOrCreateSubscription, grantTeamSeat, revokeTeamSeat, markIntroOfferUsed,
} from './stripeService.js';
import { renewalTerms, invoiceSubscriptionId, subscriptionPeriodEndIso } from './stripePricing.js';
import { BUSINESS_PLANS } from '../config/credits.js';
import {
  sendPurchaseConfirmation, sendTeamPaymentFailed, sendTeamPaymentIssueMember,
  sendTeamSeatsSuspended, sendTeamSeatsRestored, sendTeamEnded,
} from './emailService.js';
import { getPostHog } from './posthogClient.js';

// ── Model ─────────────────────────────────────────────────────────────────────
// teams.status:        active | past_due (Stripe is retrying, everyone keeps
//                      access) | suspended (Stripe gave up: unpaid) | cancelled
// team_members.status: invited | active | suspended hold a seat;
//                      removed | left | revoked | ended don't.
// One person = one seat = one subscriptions row with plan team/scale.

export const SEAT_HOLDING = ['invited', 'active', 'suspended'];
export const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function newInviteToken() {
  const token = crypto.randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token), expiresAt: new Date(Date.now() + INVITE_TTL_MS).toISOString() };
}

// An expired invite stops holding a seat (Resend re-reserves one if free).
export function seatsUsed(teamId) {
  return getDb().prepare(
    `SELECT COUNT(*) AS n FROM team_members
      WHERE team_id = ? AND (status IN ('active','suspended')
        OR (status = 'invited' AND (token_expires_at IS NULL OR token_expires_at > ?)))`
  ).get(teamId, new Date().toISOString()).n;
}

export function getTeam(teamId) {
  return getDb().prepare('SELECT * FROM teams WHERE id = ?').get(teamId);
}

// The team this user belongs to right now (as owner or member), if any.
// A cancelled team no longer counts.
export function currentMembership(userId) {
  return getDb().prepare(
    `SELECT m.*, t.owner_user_id, t.status AS team_status
       FROM team_members m JOIN teams t ON t.id = m.team_id
      WHERE m.user_id = ? AND m.status IN ('active','suspended') AND t.status != 'cancelled'
      ORDER BY m.joined_at DESC LIMIT 1`
  ).get(userId) || null;
}

export function minSeats(planKey) {
  return BUSINESS_PLANS[planKey]?.minSeats ?? 1;
}

function userById(userId) {
  return getDb().prepare('SELECT id, name, email FROM users WHERE id = ?').get(userId);
}

function seatHolders(teamId, statuses) {
  const marks = statuses.map(() => '?').join(',');
  return getDb().prepare(
    `SELECT m.*, u.name AS user_name, u.email AS user_email
       FROM team_members m LEFT JOIN users u ON u.id = m.user_id
      WHERE m.team_id = ? AND m.status IN (${marks})`
  ).all(teamId, ...statuses);
}

function setMemberStatus(memberId, status, extra = '') {
  getDb().prepare(
    `UPDATE team_members SET status = ?, updated_at = CURRENT_TIMESTAMP${extra} WHERE id = ?`
  ).run(status, memberId);
}

// ── Replacing a personal plan ───────────────────────────────────────────────
// A seat and a personal Stripe subscription can't share one subscriptions row,
// so joining or buying a team ends the personal plan right away. Stripe
// prorates: the unused time becomes a credit on the customer's balance, which
// Stripe applies to their next invoice (for an owner: the team's next bill).
// The local row is unlinked FIRST so the resulting `subscription.deleted`
// webhook finds nothing and can't schedule a drop to free on top of the seat.
export async function endPersonalSubscription(userId, subscriptionId) {
  getDb().prepare(
    'UPDATE subscriptions SET stripe_subscription_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND stripe_subscription_id = ?'
  ).run(userId, subscriptionId);
  try {
    await stripe.subscriptions.cancel(subscriptionId, { prorate: true, invoice_now: true });
    logger.info('personal subscription ended for team seat', { userId, subscriptionId });
  } catch (err) {
    // The team seat is already paid for; never undo it over this. Support can
    // cancel the leftover subscription by hand from this log line.
    logger.error('could not cancel personal subscription replaced by team seat', { userId, subscriptionId, errorMessage: err.message });
  }
}

// Personal paid subscription that would have to end for this user to take a seat.
export function personalPaidSubscription(userId) {
  const sub = getOrCreateSubscription(userId);
  if (!sub.stripe_subscription_id) return null;
  if (!['active', 'past_due', 'trialing'].includes(sub.status)) return null;
  return { id: sub.stripe_subscription_id, plan: sub.plan, planName: PLANS[sub.plan]?.name || sub.plan };
}

// ── Checkout → team ─────────────────────────────────────────────────────────
// Idempotent: the webhook and the success-page confirm call can both run it.
export async function createTeamFromCheckout(session) {
  const md = session.metadata || {};
  if (md.kind !== 'team') return null;
  const subscriptionId = typeof session.subscription === 'object' ? session.subscription?.id : session.subscription;
  if (!subscriptionId) return null;

  const db = getDb();
  const existing = db.prepare('SELECT * FROM teams WHERE stripe_subscription_id = ?').get(subscriptionId);
  if (existing) return existing;

  const ownerId = md.userId;
  const planKey = md.plan;
  const plan = PLANS[planKey];
  const seats = parseInt(md.seats, 10);
  const billing = md.billing === 'annual' ? 'annual' : 'monthly';
  if (!ownerId || !plan?.perSeat || !seats) {
    logger.error('team checkout metadata incomplete', { sessionId: session.id, metadata: md });
    return null;
  }

  // Period end + seats as Stripe has them (the source of truth for billing).
  let periodEnd = null;
  let quantity = seats;
  try {
    const stripeSub = await stripe.subscriptions.retrieve(subscriptionId);
    periodEnd = subscriptionPeriodEndIso(stripeSub);
    quantity = stripeSub.items?.data?.[0]?.quantity || seats;
  } catch (err) {
    logger.warn('team checkout: could not read subscription', { subscriptionId, errorMessage: err.message });
  }

  const owner = userById(ownerId);
  if (!owner) {
    logger.error('team checkout for a missing user', { ownerId, subscriptionId });
    return null;
  }
  const teamId = uuid();
  const teamName = (md.teamName || `${owner.name}'s team`).slice(0, 80);
  try {
    db.transaction(() => {
      db.prepare(
        `INSERT INTO teams (id, owner_user_id, name, plan, billing, seats, status, stripe_customer_id, stripe_subscription_id, current_period_end)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`
      ).run(teamId, ownerId, teamName, planKey, billing, quantity,
        typeof session.customer === 'object' ? session.customer?.id : session.customer, subscriptionId, periodEnd);
      // An owner who belonged to another team leaves it: one seat per person.
      const prev = currentMembership(ownerId);
      if (prev) setMemberStatus(prev.id, 'left', ', ended_at = CURRENT_TIMESTAMP');
      db.prepare(
        `INSERT INTO team_members (id, team_id, user_id, email, role, status, invited_by, joined_at)
         VALUES (?, ?, ?, ?, 'owner', 'active', ?, CURRENT_TIMESTAMP)`
      ).run(uuid(), teamId, ownerId, (owner.email || '').toLowerCase(), ownerId);
      grantTeamSeat(ownerId, teamId, planKey, `${plan.name} seat (team owner)`);
      if (md.introApplied === '1') markIntroOfferUsed(ownerId);
    })();
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return db.prepare('SELECT * FROM teams WHERE stripe_subscription_id = ?').get(subscriptionId);
    }
    throw err;
  }

  if (md.replacePersonalSubId) await endPersonalSubscription(ownerId, md.replacePersonalSubId);

  if (owner.email) {
    sendPurchaseConfirmation(owner.name, owner.email, `${plan.name} · ${quantity} seats`, plan.credits,
      `Each seat gets ${plan.credits.toLocaleString('en-US')} credits a month. ${renewalTerms(planKey, billing, quantity, { intro: md.introApplied === '1' })}`);
  }
  getPostHog()?.capture({ distinctId: String(ownerId), event: 'team_started', properties: { plan: planKey, billing, seats: quantity } });
  logger.info('team created', { teamId, plan: planKey, billing, seats: quantity });
  return getTeam(teamId);
}

// ── Lifecycle ─────────────────────────────────────────────────────────────────

// Stripe gave up collecting (subscription unpaid): pause every seat. Members
// stay on the team and get their seat back when the team pays.
export function suspendTeam(team, reason) {
  if (team.status === 'suspended' || team.status === 'cancelled') return;
  const db = getDb();
  const members = seatHolders(team.id, ['active']);
  for (const m of members) {
    if (m.user_id) revokeTeamSeat(m.user_id, `${team.name} paused: ${reason}`, { keepTeamId: team.id });
    setMemberStatus(m.id, 'suspended');
  }
  db.prepare("UPDATE teams SET status = 'suspended', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(team.id);
  for (const m of members) {
    if (m.user_email) sendTeamSeatsSuspended(m.user_name, m.user_email, { teamName: team.name, isOwner: m.role === 'owner' });
  }
  logger.warn('team suspended', { teamId: team.id, reason, members: members.length });
}

// Payment went through again: un-pause seats (fresh allocation) and clear any
// past_due flag on members' rows.
export function restoreTeam(team) {
  if (team.status === 'active' || team.status === 'cancelled') return;
  const db = getDb();
  const wasSuspended = team.status === 'suspended';
  const members = seatHolders(team.id, wasSuspended ? ['suspended'] : ['active']);
  for (const m of members) {
    if (wasSuspended) {
      if (m.user_id) grantTeamSeat(m.user_id, team.id, team.plan, `${PLANS[team.plan].name} seat restored (${team.name})`);
      setMemberStatus(m.id, 'active');
    } else if (m.user_id) {
      db.prepare("UPDATE subscriptions SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND team_id = ?").run(m.user_id, team.id);
    }
  }
  db.prepare("UPDATE teams SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(team.id);
  if (wasSuspended) {
    for (const m of members) if (m.user_email) sendTeamSeatsRestored(m.user_name, m.user_email, { teamName: team.name });
  }
  logger.info('team restored', { teamId: team.id, fromStatus: team.status });
}

// Subscription is gone: release every seat and close open invites.
export function endTeam(team) {
  if (team.status === 'cancelled') return;
  const db = getDb();
  const members = seatHolders(team.id, ['active', 'suspended']);
  for (const m of members) {
    if (m.user_id) {
      if (m.status === 'active') {
        revokeTeamSeat(m.user_id, `${team.name} ended`);
      } else {
        // Suspended seats are already at 0 credits; just detach them.
        db.prepare('UPDATE subscriptions SET team_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND team_id = ?').run(m.user_id, team.id);
      }
    }
    setMemberStatus(m.id, 'ended', ', ended_at = CURRENT_TIMESTAMP');
  }
  db.prepare(
    "UPDATE team_members SET status = 'revoked', token_hash = NULL, updated_at = CURRENT_TIMESTAMP WHERE team_id = ? AND status = 'invited'"
  ).run(team.id);
  db.prepare("UPDATE teams SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(team.id);
  for (const m of members) {
    if (m.user_email) sendTeamEnded(m.user_name, m.user_email, { teamName: team.name, isOwner: m.role === 'owner' });
  }
  getPostHog()?.capture({ distinctId: String(team.owner_user_id), event: 'team_ended', properties: { plan: team.plan, seats: team.seats } });
  logger.info('team ended', { teamId: team.id, members: members.length });
}

// ── Stripe webhook ────────────────────────────────────────────────────────────
// Returns true when the event belonged to a team (billing.js then skips the
// personal-plan handling). Throws on unexpected errors so Stripe retries.
export async function handleTeamStripeEvent(event) {
  const db = getDb();
  const obj = event.data.object;
  const teamBySub = (id) => (id ? db.prepare('SELECT * FROM teams WHERE stripe_subscription_id = ?').get(id) : null);

  switch (event.type) {
    case 'checkout.session.completed': {
      if (obj.metadata?.kind !== 'team') return false;
      await createTeamFromCheckout(obj);
      return true;
    }

    case 'invoice.paid': {
      const team = teamBySub(invoiceSubscriptionId(obj));
      if (!team) return false;
      if (team.status === 'past_due' || team.status === 'suspended') restoreTeam(team);
      if (obj.billing_reason === 'subscription_cycle') {
        const periodEndUnix = obj.lines?.data?.[0]?.period?.end;
        const periodEnd = periodEndUnix ? new Date(periodEndUnix * 1000).toISOString() : null;
        db.prepare('UPDATE teams SET current_period_end = COALESCE(?, current_period_end), updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(periodEnd, team.id);
        // Monthly teams refill every seat on the billing date (and push each
        // member's lazy reset to it, so nobody gets two refills). Annual teams
        // refill every 30 days per member through the lazy reset.
        const nextReset = team.billing === 'monthly' ? periodEnd : null;
        for (const m of seatHolders(team.id, ['active'])) {
          if (m.user_id) grantTeamSeat(m.user_id, team.id, team.plan, `Monthly credits for ${PLANS[team.plan].name} seat`, nextReset);
        }
      }
      return true;
    }

    case 'invoice.payment_failed': {
      const team = teamBySub(invoiceSubscriptionId(obj));
      if (!team) return false;
      const firstFailure = team.status === 'active';
      if (firstFailure) {
        db.prepare("UPDATE teams SET status = 'past_due', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(team.id);
        db.prepare("UPDATE subscriptions SET status = 'past_due', updated_at = CURRENT_TIMESTAMP WHERE team_id = ?").run(team.id);
      }
      const owner = userById(team.owner_user_id);
      // Owner hears about every failed attempt (like personal plans); members
      // only once, when the team first goes past due.
      if (owner?.email) sendTeamPaymentFailed(owner.name, owner.email, { teamName: team.name, planName: PLANS[team.plan].name });
      if (firstFailure) {
        for (const m of seatHolders(team.id, ['active'])) {
          if (m.role !== 'owner' && m.user_email) sendTeamPaymentIssueMember(m.user_name, m.user_email, { teamName: team.name, ownerName: owner?.name || 'Your admin' });
        }
      }
      logger.warn('team payment failed', { teamId: team.id, attempt: obj.attempt_count });
      return true;
    }

    case 'customer.subscription.updated': {
      const team = teamBySub(obj.id);
      if (!team) return false;
      const quantity = obj.items?.data?.[0]?.quantity;
      db.prepare(
        `UPDATE teams SET seats = COALESCE(?, seats), current_period_end = COALESCE(?, current_period_end),
                cancel_at_period_end = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
      ).run(quantity || null, subscriptionPeriodEndIso(obj), obj.cancel_at_period_end ? 1 : 0, team.id);
      const fresh = getTeam(team.id);
      if (['unpaid', 'incomplete_expired', 'paused'].includes(obj.status)) suspendTeam(fresh, `subscription ${obj.status}`);
      else if (obj.status === 'canceled') endTeam(fresh);
      else if (obj.status === 'past_due' && fresh.status === 'active') {
        db.prepare("UPDATE teams SET status = 'past_due', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(team.id);
      } else if ((obj.status === 'active' || obj.status === 'trialing') && fresh.status !== 'active') restoreTeam(fresh);
      return true;
    }

    case 'customer.subscription.deleted': {
      const team = teamBySub(obj.id);
      if (!team) return false;
      endTeam(team);
      return true;
    }

    default:
      return false;
  }
}
