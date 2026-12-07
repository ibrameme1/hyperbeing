// Team-plan test helper (TEST MODE ONLY). Run where the database lives:
// locally, or on Railway with `railway ssh` / `railway run`.
//
//   node scripts/team-test.js list                       # every team, seats, members, statuses
//   node scripts/team-test.js simulate <owner-email> <event>
//        events: payment_failed | unpaid | paid | renew | cancel
//   node scripts/team-test.js reset-intro <email>        # let an account get the intro price again
//
// `simulate` posts a correctly SIGNED fake Stripe webhook to your running API
// (API_URL, default http://localhost:3001), so it goes through exactly the code
// real Stripe events do. It lets you test pausing, restoring, renewals and
// cancellation in minutes instead of waiting for Stripe's retry schedule.
// Refuses to run with a live Stripe key.
import 'dotenv/config';
import Stripe from 'stripe';

if ((process.env.STRIPE_SECRET_KEY || '').startsWith('sk_live_')) {
  console.error('Refusing: STRIPE_SECRET_KEY is a LIVE key. This helper is for test mode only.');
  process.exit(1);
}

const { initDatabase, getDb } = await import('../database.js');
initDatabase();
const db = getDb();
const [cmd, arg1, arg2] = process.argv.slice(2);

function teamOf(email) {
  const user = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(email || '');
  if (!user) { console.error(`No user with email ${email}`); process.exit(1); }
  const team = db.prepare("SELECT * FROM teams WHERE owner_user_id = ? ORDER BY created_at DESC LIMIT 1").get(user.id);
  if (!team) { console.error(`${email} doesn't own a team`); process.exit(1); }
  return team;
}

function list() {
  const teams = db.prepare('SELECT t.*, u.email AS owner FROM teams t JOIN users u ON u.id = t.owner_user_id ORDER BY t.created_at DESC').all();
  if (!teams.length) return console.log('No teams yet.');
  for (const t of teams) {
    console.log(`\n${t.name}  [${t.status}]  ${t.plan} ${t.billing}  ${t.seats} seats  owner ${t.owner}`);
    console.log(`  stripe ${t.stripe_subscription_id}  period end ${t.current_period_end || '-'}${t.cancel_at_period_end ? '  (cancels at period end)' : ''}`);
    const members = db.prepare(
      `SELECT m.email, m.role, m.status, s.plan, s.credits_remaining, s.credits_total, s.status AS sub_status
         FROM team_members m LEFT JOIN subscriptions s ON s.user_id = m.user_id
        WHERE m.team_id = ? ORDER BY m.invited_at`
    ).all(t.id);
    for (const m of members) {
      const credits = m.credits_total != null ? `${m.credits_remaining}/${m.credits_total} credits, plan ${m.plan}, billing ${m.sub_status}` : '';
      console.log(`  - ${m.email.padEnd(36)} ${m.role.padEnd(6)} ${m.status.padEnd(9)} ${credits}`);
    }
  }
}

async function simulate(email, event) {
  const team = teamOf(email);
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) { console.error('Set STRIPE_WEBHOOK_SECRET (the same one the API uses).'); process.exit(1); }
  const sub = team.stripe_subscription_id;
  const periodEnd = Math.floor(Date.now() / 1000) + (team.billing === 'annual' ? 365 : 30) * 86400;
  const events = {
    payment_failed: { type: 'invoice.payment_failed', object: { object: 'invoice', subscription: sub, attempt_count: 1 } },
    unpaid: { type: 'customer.subscription.updated', object: { object: 'subscription', id: sub, status: 'unpaid', cancel_at_period_end: false, items: { data: [{ quantity: team.seats }] } } },
    paid: { type: 'invoice.paid', object: { object: 'invoice', subscription: sub, billing_reason: 'manual' } },
    renew: { type: 'invoice.paid', object: { object: 'invoice', subscription: sub, billing_reason: 'subscription_cycle', lines: { data: [{ period: { end: periodEnd } }] } } },
    cancel: { type: 'customer.subscription.deleted', object: { object: 'subscription', id: sub, status: 'canceled' } },
  };
  const e = events[event];
  if (!e) { console.error(`Unknown event. Use one of: ${Object.keys(events).join(', ')}`); process.exit(1); }
  const payload = JSON.stringify({ id: `evt_test_${Date.now()}`, object: 'event', type: e.type, data: { object: e.object } });
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret });
  const url = `${process.env.API_URL || 'http://localhost:3001'}/api/billing/webhook`;
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': header }, body: payload });
  console.log(`${e.type} -> ${url}: ${res.status} ${await res.text()}`);
  if (event === 'cancel') console.log('Note: this only ends the team in HyperBeing. Cancel the test subscription in the Stripe dashboard too.');
  list();
}

if (cmd === 'list') list();
else if (cmd === 'simulate') await simulate(arg1, arg2);
else if (cmd === 'reset-intro') {
  const r = db.prepare('UPDATE subscriptions SET intro_offer_used_at = NULL WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower(?))').run(arg1 || '');
  console.log(r.changes ? `Intro price available again for ${arg1}.` : `No account ${arg1}.`);
} else {
  console.log('Usage: node scripts/team-test.js list | simulate <owner-email> <payment_failed|unpaid|paid|renew|cancel> | reset-intro <email>');
}
// database.js keeps a timer alive; exit explicitly.
process.exit(0);
