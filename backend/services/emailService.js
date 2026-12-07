import { Resend } from 'resend';
import { logger } from './logger.js';

// Lazily constructed — new Resend(undefined) THROWS at import time, which
// used to crash the whole server on boot when RESEND_API_KEY was unset
// (email is meant to degrade silently like every other optional integration).
let _resend = null;
function getResend() {
  if (!process.env.RESEND_API_KEY) return null;
  if (!_resend) _resend = new Resend(process.env.RESEND_API_KEY);
  return _resend;
}

const FROM = process.env.EMAIL_FROM || 'HyperBeing <onboarding@resend.dev>';

// True when Resend is configured. Callers gate on this to know whether a
// verification code was actually delivered — when email degrades silently
// (no RESEND_API_KEY) the signup flow surfaces the code another way in dev.
export function isEmailConfigured() {
  return !!getResend();
}

function appUrl() {
  return process.env.FRONTEND_URL || 'https://hyperbeing.co';
}

// ── Base template ─────────────────────────────────────────────────────────────

function base(content) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>HyperBeing</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:40px 16px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">

        <!-- Logo -->
        <tr><td style="padding-bottom:24px;text-align:center;">
          <span style="font-size:22px;font-weight:800;color:#18181b;letter-spacing:-0.5px;">Hyper<span style="color:#7c3aed;">Being</span></span>
        </td></tr>

        <!-- Card -->
        <tr><td style="background:#ffffff;border-radius:16px;padding:40px 36px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
          ${content}
        </td></tr>

        <!-- Footer -->
        <tr><td style="padding-top:24px;text-align:center;font-size:12px;color:#a1a1aa;">
          HyperBeing · AI-powered presentations ·
          <a href="${appUrl()}" style="color:#7c3aed;text-decoration:none;">hyperbeing.co</a>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function btn(text, url) {
  return `<a href="${url}" style="display:inline-block;margin-top:24px;padding:13px 28px;background:#7c3aed;color:#fff;border-radius:10px;font-weight:600;font-size:15px;text-decoration:none;">${text}</a>`;
}

function divider() {
  return `<hr style="border:none;border-top:1px solid #f4f4f5;margin:28px 0;" />`;
}

function tag(text, color = '#7c3aed') {
  return `<span style="display:inline-block;padding:3px 10px;background:${color}18;color:${color};border-radius:99px;font-size:12px;font-weight:600;">${text}</span>`;
}

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ── Low-level send (never throws — logs errors) ───────────────────────────────

async function send(to, subject, html) {
  const resend = getResend();
  if (!resend) return;
  try {
    const { error } = await resend.emails.send({ from: FROM, to, subject, html });
    if (error) logger.warn('email send failed', { to, subject, error: error.message });
  } catch (err) {
    logger.warn('email send error', { to, subject, errorMessage: err.message });
  }
}

// ── 1. Welcome ────────────────────────────────────────────────────────────────

export async function sendWelcomeEmail(name, email) {
  const html = base(`
    <p style="margin:0 0 4px;font-size:13px;color:#7c3aed;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">Welcome aboard 🎉</p>
    <h1 style="margin:0 0 16px;font-size:26px;font-weight:800;color:#18181b;line-height:1.2;">Hey ${name}, you made it!</h1>
    <p style="margin:0 0 16px;font-size:15px;color:#52525b;line-height:1.6;">
      Your HyperBeing account is all set up. Turn any idea into a stunning presentation in seconds — seriously, try it.
    </p>
    <p style="margin:0;font-size:15px;color:#52525b;line-height:1.6;">
      You've got <strong style="color:#18181b;">54 free credits</strong> to play with. No credit card needed.
    </p>
    ${btn('Make your first presentation →', appUrl())}
    ${divider()}
    <p style="margin:0;font-size:13px;color:#a1a1aa;">Questions? Just reply to this email — we actually read them.</p>
  `);
  await send(email, 'Your HyperBeing account is ready ✨', html);
}

// ── 1b. Email verification code ───────────────────────────────────────────────

export async function sendVerificationCode(name, email, code) {
  const html = base(`
    <p style="margin:0 0 4px;font-size:13px;color:#7c3aed;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">Confirm your email 📧</p>
    <h1 style="margin:0 0 16px;font-size:26px;font-weight:800;color:#18181b;line-height:1.2;">Hey ${escapeHtml(name)}, one quick step.</h1>
    <p style="margin:0 0 20px;font-size:15px;color:#52525b;line-height:1.6;">
      Enter this code back in HyperBeing to finish creating your account:
    </p>
    <div style="text-align:center;margin:8px 0 4px;">
      <span style="display:inline-block;padding:16px 28px;background:#f9f8ff;border:1px solid #ece9ff;border-radius:12px;font-size:32px;font-weight:800;letter-spacing:10px;color:#18181b;">${escapeHtml(code)}</span>
    </div>
    ${divider()}
    <p style="margin:0;font-size:13px;color:#a1a1aa;">This code expires in 10 minutes. If you didn't try to sign up, you can safely ignore this email.</p>
  `);
  await send(email, `${code} is your HyperBeing verification code`, html);
}

// ── 1c. Password reset code ───────────────────────────────────────────────────

export async function sendPasswordResetCode(name, email, code) {
  const html = base(`
    <p style="margin:0 0 4px;font-size:13px;color:#7c3aed;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">Reset your password 🔑</p>
    <h1 style="margin:0 0 16px;font-size:26px;font-weight:800;color:#18181b;line-height:1.2;">Hey ${escapeHtml(name)}, let's get you back in.</h1>
    <p style="margin:0 0 20px;font-size:15px;color:#52525b;line-height:1.6;">
      Enter this code back in HyperBeing to choose a new password:
    </p>
    <div style="text-align:center;margin:8px 0 4px;">
      <span style="display:inline-block;padding:16px 28px;background:#f9f8ff;border:1px solid #ece9ff;border-radius:12px;font-size:32px;font-weight:800;letter-spacing:10px;color:#18181b;">${escapeHtml(code)}</span>
    </div>
    ${divider()}
    <p style="margin:0;font-size:13px;color:#a1a1aa;">This code expires in 10 minutes. If you didn't ask to reset your password, you can safely ignore this email — your account is unchanged.</p>
  `);
  await send(email, `${code} is your HyperBeing password reset code`, html);
}

// ── 2. Purchase confirmation ──────────────────────────────────────────────────

export async function sendPurchaseConfirmation(name, email, planName, credits, renewalNote = null) {
  const html = base(`
    <p style="margin:0 0 4px;font-size:13px;color:#16a34a;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">Payment confirmed ✅</p>
    <h1 style="margin:0 0 16px;font-size:26px;font-weight:800;color:#18181b;line-height:1.2;">You're on ${planName} now.</h1>
    <p style="margin:0 0 20px;font-size:15px;color:#52525b;line-height:1.6;">
      Thanks for the upgrade, ${name}! Your account has been topped up with <strong style="color:#18181b;">${credits} credits</strong> — go wild.
    </p>
    <table cellpadding="0" cellspacing="0" style="background:#f9f8ff;border-radius:10px;padding:16px 20px;width:100%;">
      <tr>
        <td style="font-size:13px;color:#71717a;">Plan</td>
        <td style="font-size:13px;color:#18181b;font-weight:700;text-align:right;">${planName}</td>
      </tr>
      <tr>
        <td style="font-size:13px;color:#71717a;padding-top:8px;">Credits</td>
        <td style="font-size:13px;color:#18181b;font-weight:700;text-align:right;padding-top:8px;">${credits}</td>
      </tr>
    </table>
    ${renewalNote ? `<p style="margin:20px 0 0;font-size:13px;color:#71717a;line-height:1.6;">${escapeHtml(renewalNote)}</p>` : ''}
    ${btn('Start creating →', appUrl())}
    ${divider()}
    <p style="margin:0;font-size:13px;color:#a1a1aa;">Manage your billing anytime at <a href="${appUrl()}/billing" style="color:#7c3aed;">hyperbeing.co/billing</a></p>
  `);
  await send(email, `You're on ${planName} — let's go! 🚀`, html);
}

// ── 3. Plan upgraded ──────────────────────────────────────────────────────────

export async function sendPlanUpgraded(name, email, newPlanName, credits) {
  const html = base(`
    <p style="margin:0 0 4px;font-size:13px;color:#7c3aed;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">Level up ⬆️</p>
    <h1 style="margin:0 0 16px;font-size:26px;font-weight:800;color:#18181b;line-height:1.2;">Welcome to ${newPlanName}, ${name}!</h1>
    <p style="margin:0 0 16px;font-size:15px;color:#52525b;line-height:1.6;">
      Your plan has been upgraded and your credits have been refreshed. You now have <strong style="color:#18181b;">${credits} credits</strong> ready to go.
    </p>
    ${btn('Keep building →', appUrl())}
  `);
  await send(email, `Upgraded to ${newPlanName} ⬆️`, html);
}

// ── 4. Plan downgrade scheduled ───────────────────────────────────────────────

export async function sendPlanDowngradeScheduled(name, email, currentPlan, pendingPlan, periodEnd) {
  const date = periodEnd ? new Date(periodEnd).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : 'end of billing period';
  const html = base(`
    <p style="margin:0 0 4px;font-size:13px;color:#f59e0b;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">Plan change scheduled</p>
    <h1 style="margin:0 0 16px;font-size:26px;font-weight:800;color:#18181b;line-height:1.2;">Heads up, ${name}.</h1>
    <p style="margin:0 0 16px;font-size:15px;color:#52525b;line-height:1.6;">
      You've switched from <strong style="color:#18181b;">${currentPlan}</strong> to <strong style="color:#18181b;">${pendingPlan}</strong>.
      The change kicks in on <strong style="color:#18181b;">${date}</strong> — until then, you keep everything you have now.
    </p>
    <p style="margin:0;font-size:15px;color:#52525b;line-height:1.6;">
      Changed your mind? You can revert anytime before then from your billing page.
    </p>
    ${btn('Manage billing', `${appUrl()}/billing`)}
  `);
  await send(email, `Your plan changes on ${date}`, html);
}

// ── 5. Subscription cancelled ─────────────────────────────────────────────────

export async function sendSubscriptionCancelled(name, email) {
  const html = base(`
    <p style="margin:0 0 4px;font-size:13px;color:#71717a;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">Subscription cancelled</p>
    <h1 style="margin:0 0 16px;font-size:26px;font-weight:800;color:#18181b;line-height:1.2;">Sorry to see you go, ${name}.</h1>
    <p style="margin:0 0 16px;font-size:15px;color:#52525b;line-height:1.6;">
      Your subscription has been cancelled and your account is back on the free plan. Your presentations are still there — nothing gets deleted.
    </p>
    <p style="margin:0;font-size:15px;color:#52525b;line-height:1.6;">
      If something wasn't working right, just reply and tell us — we'd genuinely love to fix it.
    </p>
    ${btn('Come back anytime', `${appUrl()}/pricing`)}
  `);
  await send(email, 'Your subscription has been cancelled', html);
}

// ── 6. Renewal receipt ────────────────────────────────────────────────────────

export async function sendRenewalReceipt(name, email, planName, credits) {
  const html = base(`
    <p style="margin:0 0 4px;font-size:13px;color:#16a34a;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">Renewed 🔄</p>
    <h1 style="margin:0 0 16px;font-size:26px;font-weight:800;color:#18181b;line-height:1.2;">You're all set for another month.</h1>
    <p style="margin:0 0 20px;font-size:15px;color:#52525b;line-height:1.6;">
      Hey ${name}, your <strong style="color:#18181b;">${planName}</strong> plan just renewed and your credits have been topped up.
    </p>
    <table cellpadding="0" cellspacing="0" style="background:#f9f8ff;border-radius:10px;padding:16px 20px;width:100%;">
      <tr>
        <td style="font-size:13px;color:#71717a;">Plan</td>
        <td style="font-size:13px;color:#18181b;font-weight:700;text-align:right;">${planName}</td>
      </tr>
      <tr>
        <td style="font-size:13px;color:#71717a;padding-top:8px;">Credits refreshed</td>
        <td style="font-size:13px;color:#18181b;font-weight:700;text-align:right;padding-top:8px;">${credits}</td>
      </tr>
    </table>
    ${btn('Get creating →', appUrl())}
    ${divider()}
    <p style="margin:0;font-size:13px;color:#a1a1aa;">To manage or cancel your plan visit <a href="${appUrl()}/billing" style="color:#7c3aed;">your billing page</a>.</p>
  `);
  await send(email, `${planName} renewed — ${credits} fresh credits waiting 🎨`, html);
}

// ── 7. Payment failed ─────────────────────────────────────────────────────────

export async function sendPaymentFailed(name, email, planName) {
  const html = base(`
    <p style="margin:0 0 4px;font-size:13px;color:#dc2626;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">Action needed ⚠️</p>
    <h1 style="margin:0 0 16px;font-size:26px;font-weight:800;color:#18181b;line-height:1.2;">Payment didn't go through, ${name}.</h1>
    <p style="margin:0 0 16px;font-size:15px;color:#52525b;line-height:1.6;">
      We couldn't charge your card for your <strong style="color:#18181b;">${planName}</strong> subscription. Happens to the best of us — just update your payment method and you'll be back in business.
    </p>
    <p style="margin:0;font-size:15px;color:#52525b;line-height:1.6;">
      If we can't collect payment soon, your account will drop to the free plan.
    </p>
    ${btn('Update payment method →', `${appUrl()}/billing`)}
    ${divider()}
    <p style="margin:0;font-size:13px;color:#a1a1aa;">Need help? Reply to this email and we'll sort it out.</p>
  `);
  await send(email, 'Payment failed — update your card to stay on ' + planName, html);
}

// ── 8. Credits granted by admin ───────────────────────────────────────────────

export async function sendCreditsGranted(name, email, creditsAdded, newBalance) {
  const html = base(`
    <p style="margin:0 0 4px;font-size:13px;color:#7c3aed;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">Gift from us 🎁</p>
    <h1 style="margin:0 0 16px;font-size:26px;font-weight:800;color:#18181b;line-height:1.2;">You just got ${creditsAdded} bonus credits!</h1>
    <p style="margin:0 0 20px;font-size:15px;color:#52525b;line-height:1.6;">
      Hey ${name}, we dropped some extra credits into your account. Your balance is now <strong style="color:#18181b;">${newBalance} credits</strong>. Enjoy!
    </p>
    ${btn('Go make something →', appUrl())}
  `);
  await send(email, `🎁 You got ${creditsAdded} bonus credits!`, html);
}

// ── 9. Presentation ready ─────────────────────────────────────────────────────

export async function sendPresentationReady(name, email, presentationId, title) {
  const presUrl = `${appUrl()}/presentation/${presentationId}`;
  const displayTitle = title && title !== 'Untitled Presentation' ? title : 'your presentation';
  const html = base(`
    <p style="margin:0 0 4px;font-size:13px;color:#7c3aed;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">Done! ✨</p>
    <h1 style="margin:0 0 16px;font-size:26px;font-weight:800;color:#18181b;line-height:1.2;">${displayTitle} is ready.</h1>
    <p style="margin:0 0 16px;font-size:15px;color:#52525b;line-height:1.6;">
      Hey ${name}, we just finished building your slides. Click below to check them out — and feel free to keep tweaking until it's perfect.
    </p>
    ${btn('View presentation →', presUrl)}
    ${divider()}
    <p style="margin:0;font-size:13px;color:#a1a1aa;">This was created with HyperBeing — AI-powered presentations.</p>
  `);
  await send(email, `"${displayTitle}" is ready to view 👀`, html);
}

// ── 10b. User feedback notification (sent to the team inbox) ───────────────────

const FEEDBACK_INBOX = process.env.FEEDBACK_EMAIL || 'team@hyperbeing.co';

export async function sendFeedbackNotification(name, email, message, page) {
  const html = base(`
    <p style="margin:0 0 4px;font-size:13px;color:#7c3aed;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">New feedback 💬</p>
    <h1 style="margin:0 0 16px;font-size:26px;font-weight:800;color:#18181b;line-height:1.2;">${escapeHtml(name)} sent feedback</h1>
    <p style="margin:0 0 8px;font-size:13px;color:#a1a1aa;">From: ${escapeHtml(email)}${page ? ` &middot; Page: ${escapeHtml(page)}` : ''}</p>
    <p style="margin:0;font-size:15px;color:#52525b;line-height:1.6;white-space:pre-wrap;border-left:3px solid #8b5cf6;padding-left:12px;">${escapeHtml(message)}</p>
  `);
  await send(FEEDBACK_INBOX, `Feedback from ${escapeHtml(name)}`, html);
}

// ── 10. Account deleted ───────────────────────────────────────────────────────

export async function sendAccountDeleted(name, email) {
  const html = base(`
    <p style="margin:0 0 4px;font-size:13px;color:#71717a;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">Account deleted</p>
    <h1 style="margin:0 0 16px;font-size:26px;font-weight:800;color:#18181b;line-height:1.2;">All gone, ${name}.</h1>
    <p style="margin:0 0 16px;font-size:15px;color:#52525b;line-height:1.6;">
      Your HyperBeing account and all associated data have been permanently deleted. No hard feelings — if you ever want to come back, the door's always open.
    </p>
    <p style="margin:0;font-size:15px;color:#52525b;line-height:1.6;">
      If you didn't request this deletion, reply to this email immediately.
    </p>
  `);
  await send(email, 'Your HyperBeing account has been deleted', html);
}

// ── Teams (business plans) ────────────────────────────────────────────────────
// Every team email names the team and who runs it, so a member always knows
// whose account a seat belongs to.

function teamEmail(kicker, kickerColor, title, body, cta) {
  return base(`
    <p style="margin:0 0 4px;font-size:13px;color:${kickerColor};font-weight:600;text-transform:uppercase;letter-spacing:.5px;">${kicker}</p>
    <h1 style="margin:0 0 16px;font-size:26px;font-weight:800;color:#18181b;line-height:1.2;">${title}</h1>
    ${body.map((p) => `<p style="margin:0 0 16px;font-size:15px;color:#52525b;line-height:1.6;">${p}</p>`).join('')}
    ${cta ? btn(cta[0], cta[1]) : ''}
    ${divider()}
    <p style="margin:0;font-size:13px;color:#a1a1aa;">Questions? Reply to this email and we'll help.</p>
  `);
}

export async function sendTeamInvite(email, { inviterName, teamName, planName, credits, joinUrl }) {
  const html = teamEmail('You\'re invited 👋', '#7c3aed',
    `Join ${escapeHtml(teamName)} on HyperBeing`,
    [
      `<strong style="color:#18181b;">${escapeHtml(inviterName)}</strong> added you to their team on the <strong style="color:#18181b;">${escapeHtml(planName)}</strong> plan. Your seat comes with <strong style="color:#18181b;">${Number(credits).toLocaleString('en-US')} credits every month</strong>, your own login and your own decks.`,
      `Accept with this email address (${escapeHtml(email)}). If you don't have a HyperBeing account yet, you can create one in a minute. The invite expires in 14 days.`,
    ],
    ['Accept invite →', joinUrl]);
  await send(email, `${inviterName} invited you to ${teamName} on HyperBeing`, html);
}

export async function sendTeamMemberJoined(ownerName, ownerEmail, { memberName, memberEmail, teamName, seatsUsed, seats }) {
  const html = teamEmail('New teammate ✅', '#16a34a',
    `${escapeHtml(memberName)} joined ${escapeHtml(teamName)}`,
    [`${escapeHtml(memberName)} (${escapeHtml(memberEmail)}) accepted your invite and now has their seat. You're using <strong style="color:#18181b;">${seatsUsed} of ${seats} seats</strong>.`],
    ['Manage your team →', `${appUrl()}/team`]);
  await send(ownerEmail, `${memberName} joined ${teamName}`, html);
}

export async function sendTeamMemberRemoved(memberName, memberEmail, { teamName, ownerName }) {
  const html = teamEmail('Seat removed', '#dc2626',
    `You're no longer on ${escapeHtml(teamName)}`,
    [
      `${escapeHtml(ownerName)} removed you from <strong style="color:#18181b;">${escapeHtml(teamName)}</strong>, so the team's monthly credits no longer apply to your account. Your decks are still yours.`,
      'You can keep using HyperBeing with a personal plan whenever you like.',
    ],
    ['See plans →', `${appUrl()}/#pricing`]);
  await send(memberEmail, `You were removed from ${teamName}`, html);
}

export async function sendTeamMemberLeft(ownerName, ownerEmail, { memberName, memberEmail, teamName }) {
  const html = teamEmail('Seat freed up', '#7c3aed',
    `${escapeHtml(memberName)} left ${escapeHtml(teamName)}`,
    [`${escapeHtml(memberName)} (${escapeHtml(memberEmail)}) left the team. Their seat is free again: invite someone else, or lower your seat count from your team page.`],
    ['Manage your team →', `${appUrl()}/team`]);
  await send(ownerEmail, `${memberName} left ${teamName}`, html);
}

export async function sendTeamPaymentFailed(ownerName, ownerEmail, { teamName, planName }) {
  const html = teamEmail('Action needed ⚠️', '#dc2626',
    `Payment for ${escapeHtml(teamName)} didn't go through`,
    [
      `We couldn't charge your card for the <strong style="color:#18181b;">${escapeHtml(planName)}</strong> plan. Your team keeps access while we retry, but if the payment can't be collected, every seat is paused.`,
      'Update your payment method to keep everyone working.',
    ],
    ['Update payment method →', `${appUrl()}/team`]);
  await send(ownerEmail, `Payment failed for ${teamName}`, html);
}

export async function sendTeamPaymentIssueMember(memberName, memberEmail, { teamName, ownerName }) {
  const html = teamEmail('Heads-up', '#d97706',
    `There's a billing issue on ${escapeHtml(teamName)}`,
    [`The latest payment for ${escapeHtml(teamName)} didn't go through. You still have access for now, and ${escapeHtml(ownerName)} has been asked to update the card. Nothing for you to do.`],
    null);
  await send(memberEmail, `Billing issue on ${teamName}`, html);
}

export async function sendTeamSeatsSuspended(name, email, { teamName, isOwner }) {
  const html = teamEmail('Access paused', '#dc2626',
    `${escapeHtml(teamName)} is paused`,
    [
      isOwner
        ? 'We couldn\'t collect payment for your team, so every seat is paused and its credits are on hold. Pay the open invoice and everyone gets their seat back right away.'
        : `We couldn't collect payment for ${escapeHtml(teamName)}, so your seat is paused. It comes back as soon as the team's admin pays the open invoice. Your decks are safe.`,
    ],
    isOwner ? ['Fix billing →', `${appUrl()}/team`] : null);
  await send(email, `${teamName} is paused`, html);
}

export async function sendTeamSeatsRestored(name, email, { teamName }) {
  const html = teamEmail('You\'re back ✅', '#16a34a',
    `${escapeHtml(teamName)} is active again`,
    ['Payment went through and your seat is active again, with a fresh monthly credit allocation.'],
    ['Open HyperBeing →', `${appUrl()}/dashboard`]);
  await send(email, `${teamName} is active again`, html);
}

export async function sendTeamEnded(name, email, { teamName, isOwner }) {
  const html = teamEmail('Team plan ended', '#7c3aed',
    `${escapeHtml(teamName)} has ended`,
    [
      isOwner
        ? 'Your team subscription has ended and every seat has been released. Your decks are still in your account.'
        : `The ${escapeHtml(teamName)} subscription has ended, so your seat has been released. Your decks are still yours.`,
      'You can keep going with a personal plan anytime.',
    ],
    ['See plans →', `${appUrl()}/#pricing`]);
  await send(email, `${teamName} has ended`, html);
}
