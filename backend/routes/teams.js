import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { authMiddleware } from '../middleware/auth.js';
import { billingLimiter } from '../middleware/rateLimits.js';
import { validate, isEnum, isEmail, isOptionalString, isIntBetween, isString } from '../middleware/validate.js';
import { getDb } from '../database.js';
import { logger } from '../services/logger.js';
import {
  stripe, PLANS, getOrCreateSubscription, grantTeamSeat, revokeTeamSeat, introOfferAvailable, isAdmin,
} from '../services/stripeService.js';
import {
  assertPriceMatches, introCoupon, renewalTerms, subscriptionPeriodEndIso,
} from '../services/stripePricing.js';
import {
  seatsUsed, getTeam, currentMembership, minSeats, newInviteToken, hashToken, personalPaidSubscription,
  endPersonalSubscription, createTeamFromCheckout,
} from '../services/teamService.js';
import { BUSINESS_PLANS } from '../config/credits.js';
import {
  sendTeamInvite, sendTeamMemberJoined, sendTeamMemberRemoved, sendTeamMemberLeft,
} from '../services/emailService.js';
import { getPostHog } from '../services/posthogClient.js';

const router = Router();

function frontendUrl() {
  return process.env.FRONTEND_URL || 'http://localhost:5173';
}

const normEmail = (e) => String(e || '').trim().toLowerCase();

function userById(userId) {
  return getDb().prepare('SELECT id, name, email FROM users WHERE id = ?').get(userId);
}

// The team this user owns (not cancelled), for owner-only routes.
function ownedTeam(userId) {
  return getDb().prepare(
    "SELECT * FROM teams WHERE owner_user_id = ? AND status != 'cancelled' ORDER BY created_at DESC LIMIT 1"
  ).get(userId) || null;
}

function requireOwner(req, res) {
  const team = ownedTeam(req.userId);
  if (!team) {
    res.status(403).json({ error: 'Only the team owner can do that.' });
    return null;
  }
  return team;
}

function teamPayload(team) {
  const plan = PLANS[team.plan];
  return {
    id: team.id,
    name: team.name,
    plan: team.plan,
    plan_name: plan.name,
    billing: team.billing,
    seats: team.seats,
    seats_used: seatsUsed(team.id),
    min_seats: minSeats(team.plan),
    max_seats: BUSINESS_PLANS[team.plan].maxSeats,
    credits_per_seat: plan.credits,
    // What one more seat costs at renewal (the Stripe Price amount).
    renewal_seat_price: team.billing === 'annual' ? plan.annualRenewalMonthly * 12 : plan.price,
    status: team.status,
    current_period_end: team.current_period_end,
    cancel_at_period_end: !!team.cancel_at_period_end,
  };
}

function memberRows(teamId) {
  return getDb().prepare(
    `SELECT m.id, m.email, m.role, m.status, m.invited_at, m.joined_at, m.token_expires_at,
            u.name AS name, s.credits_remaining, s.credits_total
       FROM team_members m
       LEFT JOIN users u ON u.id = m.user_id
       LEFT JOIN subscriptions s ON s.user_id = m.user_id
      WHERE m.team_id = ? AND m.status IN ('invited','active','suspended')
      ORDER BY CASE m.role WHEN 'owner' THEN 0 ELSE 1 END, m.invited_at`
  ).all(teamId).map((m) => ({
    ...m,
    expired: m.status === 'invited' && m.token_expires_at && new Date(m.token_expires_at) < new Date(),
    // Balances are visible to the owner only for active seats.
    credits_remaining: m.status === 'active' ? m.credits_remaining : null,
    credits_total: m.status === 'active' ? m.credits_total : null,
  }));
}

// Pending invites addressed to this user's email (so someone who signs in
// without the link still sees them).
function invitationsFor(email) {
  if (!email) return [];
  return getDb().prepare(
    `SELECT m.id, t.name AS team_name, t.plan, u.name AS inviter_name, m.token_expires_at
       FROM team_members m JOIN teams t ON t.id = m.team_id LEFT JOIN users u ON u.id = m.invited_by
      WHERE m.email = ? AND m.status = 'invited' AND t.status IN ('active','past_due')
        AND (m.token_expires_at IS NULL OR m.token_expires_at > ?)`
  ).all(normEmail(email), new Date().toISOString()).map((i) => ({
    id: i.id, team_name: i.team_name, plan_name: PLANS[i.plan]?.name || i.plan,
    credits_per_seat: PLANS[i.plan]?.credits || 0, inviter_name: i.inviter_name, expires_at: i.token_expires_at,
  }));
}

async function sendInvite(team, member, inviter) {
  const { token, hash, expiresAt } = newInviteToken();
  getDb().prepare(
    'UPDATE team_members SET token_hash = ?, token_expires_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
  ).run(hash, expiresAt, member.id);
  const plan = PLANS[team.plan];
  await sendTeamInvite(member.email, {
    inviterName: inviter?.name || 'Your teammate',
    teamName: team.name,
    planName: plan.name,
    credits: plan.credits,
    joinUrl: `${frontendUrl()}/team/join?token=${encodeURIComponent(token)}`,
  });
}

// ── GET /api/teams/me ─────────────────────────────────────────────────────────
router.get('/me', authMiddleware, (req, res) => {
  try {
    const user = userById(req.userId);
    const membership = currentMembership(req.userId);
    const invitations = invitationsFor(user?.email);
    if (!membership) return res.json({ team: null, role: null, invitations });

    const team = getTeam(membership.team_id);
    const owner = userById(team.owner_user_id);
    const isOwner = team.owner_user_id === req.userId;
    const sub = getOrCreateSubscription(req.userId);
    res.json({
      team: teamPayload(team),
      role: isOwner ? 'owner' : 'member',
      my_status: membership.status,
      owner: { name: owner?.name, email: owner?.email },
      me: { credits_remaining: sub.credits_remaining, credits_total: sub.credits_total, reset_date: sub.credits_reset_date },
      members: isOwner ? memberRows(team.id) : undefined,
      invitations: invitations.filter((i) => i.id !== membership.id),
    });
  } catch (err) {
    logger.error('load team failed', { errorMessage: err.message, userId: req.userId });
    res.status(500).json({ error: 'Could not load your team. Please try again.' });
  }
});

// ── POST /api/teams/checkout ──────────────────────────────────────────────────
// Starts Stripe Checkout for a new team: quantity = seats on the plan's per-seat
// Price, plus the one-time intro coupon (first month / first year).
router.post('/checkout', authMiddleware, billingLimiter,
  validate({
    plan: isEnum('team', 'scale'),
    billing: isEnum('monthly', 'annual'),
    seats: isIntBetween(1, 500),
    name: isOptionalString(80),
  }),
  async (req, res) => {
    const { plan: planKey, billing } = req.body;
    const seats = parseInt(req.body.seats, 10);
    const replacePersonal = req.body.replace_personal === true;
    const plan = PLANS[planKey];
    const priceId = billing === 'annual' ? plan.annualPriceId : plan.priceId;
    const { minSeats: min, maxSeats: max } = BUSINESS_PLANS[planKey];

    if (seats < min) return res.status(400).json({ error: `${plan.name} starts at ${min} seats.` });
    if (seats > max) return res.status(400).json({ error: `For more than ${max} seats, contact sales and we'll set up an Enterprise plan.` });
    if (!priceId) return res.status(400).json({ error: 'This plan isn\'t available for purchase yet. Please contact sales.' });
    if (!process.env.STRIPE_SECRET_KEY) return res.status(503).json({ error: 'Payments are not available right now. Please contact support.' });
    if (isAdmin(req.userId)) return res.status(400).json({ error: 'Admin accounts can\'t buy a team plan. Use a regular account.' });

    if (currentMembership(req.userId)) {
      return res.status(409).json({ error: 'You\'re already on a team. Manage it from your team page.', code: 'ALREADY_ON_TEAM' });
    }
    const personal = personalPaidSubscription(req.userId);
    if (personal && !replacePersonal) {
      return res.status(409).json({
        error: `Starting a team ends your personal ${personal.planName} plan. Unused time is credited to your next bill.`,
        code: 'PERSONAL_PLAN_ACTIVE',
        personal_plan: personal.planName,
      });
    }

    try {
      const price = await assertPriceMatches(priceId, planKey, billing);
      const db = getDb();
      const user = userById(req.userId);
      let sub = getOrCreateSubscription(req.userId);

      let customerId = sub.stripe_customer_id;
      if (!customerId) {
        const customer = await stripe.customers.create({ email: user.email || undefined, name: user.name, metadata: { userId: req.userId } });
        customerId = customer.id;
        db.prepare('UPDATE subscriptions SET stripe_customer_id = ? WHERE user_id = ?').run(customerId, req.userId);
      }

      const intro = introOfferAvailable(req.userId);
      const coupon = intro ? await introCoupon(planKey, billing, seats, price.currency) : null;
      const metadata = {
        kind: 'team', userId: req.userId, plan: planKey, billing, seats: String(seats),
        teamName: (req.body.name || '').trim().slice(0, 80),
        introApplied: coupon ? '1' : '0',
        ...(personal && { replacePersonalSubId: personal.id }),
      };

      const session = await stripe.checkout.sessions.create({
        customer: customerId,
        mode: 'subscription',
        line_items: [{ price: priceId, quantity: seats }],
        ...(coupon && { discounts: [{ coupon: coupon.id }] }),
        success_url: `${frontendUrl()}/team?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${frontendUrl()}/pricing`,
        metadata,
        subscription_data: { metadata: { kind: 'team', userId: req.userId, plan: planKey } },
        custom_text: { submit: { message: renewalTerms(planKey, billing, seats, { intro: !!coupon }) } },
        ...(process.env.STRIPE_TOS_CONSENT === 'true' && { consent_collection: { terms_of_service: 'required' } }),
      });
      capturePost(req.userId, 'team_checkout_started', { plan: planKey, billing, seats });
      res.json({ url: session.url });
    } catch (err) {
      if (err.message === 'PRICE_MISMATCH') {
        return res.status(503).json({ error: 'This plan is being updated. Please try again shortly or contact support.' });
      }
      logger.error('team checkout failed', { errorMessage: err.message, planKey, userId: req.userId });
      res.status(400).json({ error: 'Could not start checkout. Please try again.' });
    }
  },
);

function capturePost(userId, event, properties) {
  getPostHog()?.capture({ distinctId: String(userId), event, properties });
}

// ── POST /api/teams/confirm-session ───────────────────────────────────────────
// Success-page reconciliation in case the checkout webhook hasn't landed yet.
router.post('/confirm-session', authMiddleware, async (req, res) => {
  const sessionId = req.body?.session_id;
  if (!sessionId || typeof sessionId !== 'string') return res.status(400).json({ error: 'Missing session_id.' });
  if (!process.env.STRIPE_SECRET_KEY) return res.status(503).json({ error: 'Payments are not available right now. Please contact support.' });
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.metadata?.userId !== req.userId || session.metadata?.kind !== 'team') {
      return res.status(403).json({ error: 'This checkout session does not belong to your account.' });
    }
    const complete = session.status === 'complete' || session.payment_status === 'paid';
    if (complete) await createTeamFromCheckout(session);
    res.json({ pending: !complete });
  } catch (err) {
    logger.error('confirm team session failed', { errorMessage: err.message, userId: req.userId });
    res.status(400).json({ error: 'Could not confirm your checkout. Refresh in a moment.' });
  }
});

// ── PATCH /api/teams ──────────────────────────────────────────────────────────
router.patch('/', authMiddleware, validate({ name: isString(1, 80) }), (req, res) => {
  const team = requireOwner(req, res);
  if (!team) return;
  getDb().prepare('UPDATE teams SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(req.body.name.trim(), team.id);
  res.json({ team: teamPayload(getTeam(team.id)) });
});

// ── PATCH /api/teams/seats ────────────────────────────────────────────────────
// More seats: charged now, prorated for the rest of the period (and the card
// must go through before the seats exist). Fewer seats: no refund; the next
// bill is for the new number. Never below the plan minimum or the seats in use.
router.patch('/seats', authMiddleware, billingLimiter, validate({ seats: isIntBetween(1, 500) }), async (req, res) => {
  const team = requireOwner(req, res);
  if (!team) return;
  const seats = parseInt(req.body.seats, 10);
  const plan = PLANS[team.plan];
  const min = minSeats(team.plan);
  const used = seatsUsed(team.id);
  if (team.status !== 'active') return res.status(409).json({ error: 'Fix the team\'s billing before changing seats.' });
  if (seats < min) return res.status(400).json({ error: `${plan.name} needs at least ${min} seats.` });
  if (seats < used) return res.status(400).json({ error: `${used} seats are in use. Remove members or cancel invites first.` });
  if (seats > BUSINESS_PLANS[team.plan].maxSeats) return res.status(400).json({ error: 'For a team this size, contact sales about Enterprise.' });
  if (seats === team.seats) return res.json({ team: teamPayload(team) });
  if (!process.env.STRIPE_SECRET_KEY) return res.status(503).json({ error: 'Payments are not available right now. Please contact support.' });

  const adding = seats > team.seats;
  try {
    const stripeSub = await stripe.subscriptions.retrieve(team.stripe_subscription_id);
    const itemId = stripeSub.items.data[0]?.id;
    await stripe.subscriptions.update(team.stripe_subscription_id, {
      items: [{ id: itemId, quantity: seats }],
      proration_behavior: adding ? 'always_invoice' : 'none',
      ...(adding && { payment_behavior: 'error_if_incomplete' }),
    });
    getDb().prepare('UPDATE teams SET seats = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(seats, team.id);
    logger.info('team seats changed', { teamId: team.id, from: team.seats, to: seats });
    res.json({ team: teamPayload(getTeam(team.id)) });
  } catch (err) {
    if (err?.type === 'StripeCardError' || err?.code === 'card_declined') {
      return res.status(402).json({ error: 'Your card was declined for the new seats. Update your payment method and try again.' });
    }
    if (err?.code === 'subscription_payment_intent_requires_action') {
      return res.status(402).json({ error: 'Your card needs extra verification. Update your payment method in billing and try again.' });
    }
    logger.error('team seat change failed', { errorMessage: err.message, teamId: team.id });
    res.status(400).json({ error: 'Could not change seats. Please try again.' });
  }
});

// ── POST /api/teams/invites ───────────────────────────────────────────────────
router.post('/invites', authMiddleware, billingLimiter, validate({ email: isEmail() }), async (req, res) => {
  const team = requireOwner(req, res);
  if (!team) return;
  if (!['active', 'past_due'].includes(team.status)) return res.status(409).json({ error: 'Your team is paused. Fix billing to invite people.' });
  const email = normEmail(req.body.email);
  const db = getDb();
  const owner = userById(req.userId);
  if (email === normEmail(owner?.email)) return res.status(400).json({ error: 'You already have a seat on this team.' });

  const existing = db.prepare(
    "SELECT * FROM team_members WHERE team_id = ? AND email = ? AND status IN ('invited','active','suspended')"
  ).get(team.id, email);
  if (existing?.status === 'invited') return res.status(409).json({ error: 'That person already has an invite. Use Resend if they lost it.' });
  if (existing) return res.status(409).json({ error: 'That person is already on your team.' });
  if (seatsUsed(team.id) >= team.seats) {
    return res.status(409).json({ error: 'All your seats are taken. Add a seat first.', code: 'NO_SEATS' });
  }

  const id = uuid();
  db.prepare(
    "INSERT INTO team_members (id, team_id, email, role, status, invited_by) VALUES (?, ?, ?, 'member', 'invited', ?)"
  ).run(id, team.id, email, req.userId);
  await sendInvite(team, { id, email }, owner);
  capturePost(req.userId, 'team_invite_sent', { teamId: team.id });
  res.status(201).json({ members: memberRows(team.id), team: teamPayload(getTeam(team.id)) });
});

// ── POST /api/teams/invites/:id/resend ───────────────────────────────────────
router.post('/invites/:id/resend', authMiddleware, billingLimiter, async (req, res) => {
  const team = requireOwner(req, res);
  if (!team) return;
  const member = getDb().prepare("SELECT * FROM team_members WHERE id = ? AND team_id = ? AND status = 'invited'").get(req.params.id, team.id);
  if (!member) return res.status(404).json({ error: 'That invite no longer exists.' });
  const expired = member.token_expires_at && new Date(member.token_expires_at) < new Date();
  if (expired && seatsUsed(team.id) >= team.seats) {
    return res.status(409).json({ error: 'This invite expired and all your seats are taken. Add a seat first.', code: 'NO_SEATS' });
  }
  await sendInvite(team, member, userById(req.userId));
  res.json({ members: memberRows(team.id) });
});

// ── DELETE /api/teams/members/:id ─────────────────────────────────────────────
// Cancels an invite, or removes a member (their seat's credits go with them).
router.delete('/members/:id', authMiddleware, (req, res) => {
  const team = requireOwner(req, res);
  if (!team) return;
  const db = getDb();
  const member = db.prepare(
    "SELECT * FROM team_members WHERE id = ? AND team_id = ? AND status IN ('invited','active','suspended')"
  ).get(req.params.id, team.id);
  if (!member) return res.status(404).json({ error: 'That person isn\'t on your team.' });
  if (member.role === 'owner') return res.status(400).json({ error: 'You can\'t remove yourself. To close the team, cancel the subscription in billing.' });

  if (member.status === 'invited') {
    db.prepare("UPDATE team_members SET status = 'revoked', token_hash = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(member.id);
  } else {
    db.transaction(() => {
      if (member.user_id) revokeTeamSeat(member.user_id, `Removed from ${team.name}`);
      db.prepare("UPDATE team_members SET status = 'removed', ended_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(member.id);
    })();
    const user = member.user_id ? userById(member.user_id) : null;
    const owner = userById(req.userId);
    if (user?.email) sendTeamMemberRemoved(user.name, user.email, { teamName: team.name, ownerName: owner?.name || 'Your team admin' });
    capturePost(req.userId, 'team_member_removed', { teamId: team.id });
  }
  res.json({ members: memberRows(team.id), team: teamPayload(getTeam(team.id)) });
});

// ── POST /api/teams/leave ─────────────────────────────────────────────────────
router.post('/leave', authMiddleware, (req, res) => {
  const membership = currentMembership(req.userId);
  if (!membership) return res.status(404).json({ error: 'You\'re not on a team.' });
  if (membership.role === 'owner') return res.status(400).json({ error: 'Owners can\'t leave their own team. Cancel the subscription in billing to close it.' });
  const team = getTeam(membership.team_id);
  const db = getDb();
  db.transaction(() => {
    if (membership.status === 'active') revokeTeamSeat(req.userId, `Left ${team.name}`);
    else db.prepare('UPDATE subscriptions SET team_id = NULL WHERE user_id = ?').run(req.userId);
    db.prepare("UPDATE team_members SET status = 'left', ended_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(membership.id);
  })();
  const owner = userById(team.owner_user_id);
  const me = userById(req.userId);
  if (owner?.email) sendTeamMemberLeft(owner.name, owner.email, { memberName: me?.name || me?.email, memberEmail: me?.email, teamName: team.name });
  res.json({ left: true });
});

// ── Invite lookup + join ────────────────────────────────────────────────────
// The token is the secret; the lookup is public so a signed-out invitee can see
// which team invited them and which email to sign in with.
function inviteByToken(token) {
  if (!token || typeof token !== 'string' || token.length > 200) return null;
  return getDb().prepare(
    `SELECT m.*, t.name AS team_name, t.plan, t.status AS team_status, u.name AS inviter_name
       FROM team_members m JOIN teams t ON t.id = m.team_id LEFT JOIN users u ON u.id = m.invited_by
      WHERE m.token_hash = ?`
  ).get(hashToken(token)) || null;
}

function inviteProblem(invite) {
  if (!invite || invite.status === 'revoked') return 'This invite is no longer valid. Ask your team admin to send a new one.';
  if (invite.status === 'active') return 'This invite has already been accepted.';
  if (invite.status !== 'invited') return 'This invite is no longer valid. Ask your team admin to send a new one.';
  if (!['active', 'past_due'].includes(invite.team_status)) return 'This team isn\'t active right now. Ask your team admin.';
  if (invite.token_expires_at && new Date(invite.token_expires_at) < new Date()) return 'This invite has expired. Ask your team admin to resend it.';
  return null;
}

router.get('/invite/:token', (req, res) => {
  const invite = inviteByToken(req.params.token);
  const problem = inviteProblem(invite);
  if (problem && !invite) return res.status(404).json({ error: problem });
  const plan = PLANS[invite.plan];
  res.json({
    invite: {
      team_name: invite.team_name, inviter_name: invite.inviter_name, email: invite.email,
      plan_name: plan?.name, credits_per_seat: plan?.credits, problem,
    },
  });
});

// Join by link token, or by invite id (an invite addressed to the signed-in
// user's own email, as listed by GET /me). Either way the invite's email must
// be the account's email: seats go to the person the owner invited.
router.post('/join', authMiddleware, async (req, res) => {
  const { token, invite_id: inviteId } = req.body || {};
  const replacePersonal = req.body?.replace_personal === true;
  const db = getDb();
  const invite = token
    ? inviteByToken(token)
    : (typeof inviteId === 'string' ? db.prepare(
      `SELECT m.*, t.name AS team_name, t.plan, t.status AS team_status, u.name AS inviter_name
         FROM team_members m JOIN teams t ON t.id = m.team_id LEFT JOIN users u ON u.id = m.invited_by WHERE m.id = ?`
    ).get(inviteId) : null);
  const problem = inviteProblem(invite);
  if (problem) return res.status(invite ? 409 : 404).json({ error: problem });

  const user = userById(req.userId);
  if (normEmail(user?.email) !== invite.email) {
    return res.status(403).json({ error: `This invite is for ${invite.email}. Sign in with that email to accept it.`, code: 'WRONG_ACCOUNT' });
  }
  if (isAdmin(req.userId)) return res.status(400).json({ error: 'Admin accounts can\'t take a team seat.' });
  const current = currentMembership(req.userId);
  if (current && current.team_id !== invite.team_id) {
    return res.status(409).json({ error: 'You\'re already on another team. Leave it first, then accept this invite.', code: 'ALREADY_ON_TEAM' });
  }
  const personal = personalPaidSubscription(req.userId);
  if (personal && !replacePersonal) {
    return res.status(409).json({
      error: `Joining ends your personal ${personal.planName} plan. Unused time becomes a credit on your account for any future purchase.`,
      code: 'PERSONAL_PLAN_ACTIVE', personal_plan: personal.planName,
    });
  }

  const team = getTeam(invite.team_id);
  // Mark the seat taken first: a double click must not grant twice.
  const claimed = db.prepare(
    "UPDATE team_members SET status = 'active', user_id = ?, token_hash = NULL, joined_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'invited'"
  ).run(req.userId, invite.id);
  if (!claimed.changes) return res.status(409).json({ error: 'This invite has already been accepted.' });

  if (personal) await endPersonalSubscription(req.userId, personal.id);
  grantTeamSeat(req.userId, team.id, team.plan, `${PLANS[team.plan].name} seat on ${team.name}`);
  if (team.status === 'past_due') db.prepare("UPDATE subscriptions SET status = 'past_due' WHERE user_id = ?").run(req.userId);

  const owner = userById(team.owner_user_id);
  if (owner?.email) {
    sendTeamMemberJoined(owner.name, owner.email, {
      memberName: user.name, memberEmail: user.email, teamName: team.name, seatsUsed: seatsUsed(team.id), seats: team.seats,
    });
  }
  capturePost(req.userId, 'team_joined', { teamId: team.id, plan: team.plan });
  logger.info('team member joined', { teamId: team.id });
  res.json({ joined: true, team_name: team.name });
});

// ── POST /api/teams/sync ──────────────────────────────────────────────────────
// Owner-triggered refresh from Stripe (period end, seats, cancel flag) for the
// team page, in case a webhook was missed.
router.post('/sync', authMiddleware, async (req, res) => {
  const team = requireOwner(req, res);
  if (!team) return;
  if (!process.env.STRIPE_SECRET_KEY || !team.stripe_subscription_id) return res.json({ team: teamPayload(team) });
  try {
    const stripeSub = await stripe.subscriptions.retrieve(team.stripe_subscription_id);
    getDb().prepare(
      'UPDATE teams SET current_period_end = COALESCE(?, current_period_end), cancel_at_period_end = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    ).run(subscriptionPeriodEndIso(stripeSub), stripeSub.cancel_at_period_end ? 1 : 0, team.id);
  } catch (err) {
    logger.warn('team sync failed', { teamId: team.id, errorMessage: err.message });
  }
  res.json({ team: teamPayload(getTeam(team.id)) });
});

export default router;
