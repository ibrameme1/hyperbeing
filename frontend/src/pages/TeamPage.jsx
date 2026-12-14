import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Users, Mail, Loader2, Minus, Plus, Send, RotateCw, X, AlertTriangle, CheckCircle2, CreditCard, Pencil,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import api from '../api/client';
import { formatPlanDate } from '../hooks/usePlanCheckout';

// Team (business plan) page. Owners manage the name, seats, invites and
// members; members see their seat and can leave. Also the landing spot after a
// team checkout (?session_id=…), where we reconcile in case the webhook is late.

const card = { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' };
const muted = { color: 'rgba(255,255,255,0.5)' };
// Electric Blue fill always carries Midnight text (white fails WCAG AA on it).
const primaryBtn = { background: '#0297DE', color: '#02070A' };

const STATUS = {
  active:    { label: 'Active',    bg: 'rgba(34,197,94,0.12)',  color: '#86efac' },
  invited:   { label: 'Invited',   bg: 'rgba(245,158,11,0.12)', color: '#fcd34d' },
  expired:   { label: 'Expired',   bg: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.5)' },
  suspended: { label: 'Paused',    bg: 'rgba(248,113,113,0.12)', color: '#fca5a5' },
};

function Pill({ status }) {
  const s = STATUS[status] || STATUS.active;
  return <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md" style={{ background: s.bg, color: s.color }}>{s.label}</span>;
}

const money = (n) => '$' + Number(n).toLocaleString('en-US');

export default function TeamPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { refreshSubscription } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [finishing, setFinishing] = useState(!!params.get('session_id'));
  const [notice, setNotice] = useState(null); // { tone, text }
  const [busy, setBusy] = useState(null);
  const [email, setEmail] = useState('');
  const [seatDraft, setSeatDraft] = useState(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const pollRef = useRef(0);

  const load = useCallback(async () => {
    try {
      const { data: d } = await api.get('/teams/me');
      setData(d);
      setSeatDraft(d.team?.seats ?? null);
      return d;
    } catch (err) {
      setNotice({ tone: 'error', text: err.response?.data?.error || 'Could not load your team.' });
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  // After checkout: confirm the session (idempotent with the webhook), then
  // poll briefly until the team exists.
  useEffect(() => {
    const sessionId = params.get('session_id');
    if (!sessionId) { load(); return; }
    let cancelled = false;
    (async () => {
      try { await api.post('/teams/confirm-session', { session_id: sessionId }); } catch { /* webhook may still land */ }
      while (!cancelled && pollRef.current < 10) {
        const d = await load();
        if (d?.team) break;
        pollRef.current += 1;
        await new Promise((r) => setTimeout(r, 1500));
      }
      if (cancelled) return;
      setFinishing(false);
      refreshSubscription?.();
      setParams({}, { replace: true });
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act(key, fn, okText) {
    setBusy(key);
    setNotice(null);
    try {
      const res = await fn();
      if (okText) setNotice({ tone: 'ok', text: okText });
      await load();
      refreshSubscription?.();
      return res;
    } catch (err) {
      setNotice({ tone: 'error', text: err.response?.data?.error || 'Something went wrong. Please try again.' });
      return null;
    } finally {
      setBusy(null);
    }
  }

  const invite = (e) => {
    e.preventDefault();
    const addr = email.trim();
    if (!addr) return;
    act('invite', () => api.post('/teams/invites', { email: addr }), `Invite sent to ${addr}.`).then((r) => { if (r) setEmail(''); });
  };

  const accept = async (inv) => {
    const join = (extra = {}) => api.post('/teams/join', { invite_id: inv.id, ...extra });
    setBusy(`join:${inv.id}`);
    setNotice(null);
    try {
      try {
        await join();
      } catch (err) {
        const body = err.response?.data;
        if (body?.code !== 'PERSONAL_PLAN_ACTIVE' || !window.confirm(`${body.error}\n\nJoin the team?`)) throw err;
        await join({ replace_personal: true });
      }
      setNotice({ tone: 'ok', text: `You joined ${inv.team_name}.` });
      await load();
      refreshSubscription?.();
    } catch (err) {
      if (err.response?.data?.error) setNotice({ tone: 'error', text: err.response.data.error });
    } finally {
      setBusy(null);
    }
  };

  const openBilling = async () => {
    setBusy('portal');
    try {
      const { data: d } = await api.post('/billing/portal');
      window.location.href = d.url;
    } catch {
      setNotice({ tone: 'error', text: "Couldn't open billing. Please try again." });
      setBusy(null);
    }
  };

  const team = data?.team;
  const isOwner = data?.role === 'owner';
  const free = team ? team.seats - team.seats_used : 0;
  const seatDelta = team && seatDraft != null ? seatDraft - team.seats : 0;

  return (
    <div className="min-h-screen" style={{ background: '#0A0C0E' }}>
      <div className="border-b" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
        <div className="max-w-4xl mx-auto px-6 py-4 flex items-center gap-4">
          <button onClick={() => navigate('/dashboard')} className="flex items-center gap-2 text-sm font-medium transition-opacity hover:opacity-70" style={muted}>
            <ArrowLeft size={16} /> Dashboard
          </button>
          <span style={{ color: 'rgba(255,255,255,0.15)' }}>/</span>
          <span className="text-sm font-medium text-white">Team</span>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-6 py-10 space-y-6">
        {notice && (
          <div role={notice.tone === 'error' ? 'alert' : 'status'} className="rounded-xl px-4 py-3 text-sm flex items-start justify-between gap-3"
            style={notice.tone === 'error'
              ? { background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.25)', color: '#fca5a5' }
              : { background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.25)', color: '#86efac' }}>
            <span>{notice.text}</span>
            <button aria-label="Dismiss" onClick={() => setNotice(null)}><X size={14} /></button>
          </div>
        )}

        {(loading || finishing) && (
          <div className="rounded-2xl p-10 flex flex-col items-center gap-3 text-sm" style={{ ...card, ...muted }}>
            <Loader2 size={20} className="animate-spin" />
            {finishing ? 'Setting up your team…' : 'Loading your team…'}
          </div>
        )}

        {/* Invitations addressed to this account */}
        {!loading && !finishing && data?.invitations?.length > 0 && (
          <div className="rounded-2xl p-5 space-y-3" style={card}>
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'rgba(255,255,255,0.35)' }}>Invitations</p>
            {data.invitations.map((inv) => (
              <div key={inv.id} className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm text-white">
                  <b>{inv.team_name}</b>
                  <span style={muted}> · {inv.inviter_name || 'A teammate'} invited you to the {inv.plan_name} plan ({inv.credits_per_seat.toLocaleString()} credits a month)</span>
                </div>
                <button onClick={() => accept(inv)} disabled={!!busy} className="px-4 py-2 rounded-xl text-xs font-bold disabled:opacity-60" style={primaryBtn}>
                  {busy === `join:${inv.id}` ? 'Joining…' : 'Accept'}
                </button>
              </div>
            ))}
          </div>
        )}

        {!loading && !finishing && !team && (
          <div className="rounded-2xl p-10 text-center space-y-3" style={card}>
            <Users size={28} className="mx-auto" style={{ color: '#0297DE' }} />
            <p className="text-white font-semibold">You're not on a team yet</p>
            <p className="text-sm max-w-md mx-auto" style={muted}>
              Business plans give every teammate their own login and monthly credits, with one invoice for everyone.
            </p>
            <button onClick={() => navigate('/?plans=business#pricing')} className="mt-2 px-5 py-2.5 rounded-xl text-sm font-bold" style={primaryBtn}>See Business plans</button>
          </div>
        )}

        {!loading && !finishing && team && (
          <>
            {/* Billing state banners */}
            {team.status === 'past_due' && (
              <Banner tone="warn" title="Payment didn't go through"
                text={isOwner ? 'Everyone keeps access while we retry. Update your card so seats aren\'t paused.' : `The team's last payment failed. ${data.owner?.name || 'Your admin'} has been asked to fix it.`}
                action={isOwner && <button onClick={openBilling} className="px-3 py-1.5 rounded-lg text-xs font-bold" style={primaryBtn}>Update payment</button>} />
            )}
            {team.status === 'suspended' && (
              <Banner tone="error" title="Team paused"
                text={isOwner ? 'We couldn\'t collect payment, so every seat is paused. Pay the open invoice and seats come back right away.' : 'Your seat is paused until the team\'s admin fixes billing. Your decks are safe.'}
                action={isOwner && <button onClick={openBilling} className="px-3 py-1.5 rounded-lg text-xs font-bold" style={primaryBtn}>Fix billing</button>} />
            )}
            {team.cancel_at_period_end && team.status !== 'suspended' && (
              <Banner tone="warn" title="Team ending"
                text={`This subscription ends on ${formatPlanDate(team.current_period_end) || 'the end of the period'}. Every seat is released then.`} />
            )}

            {/* Header */}
            <div className="rounded-2xl p-6 flex flex-wrap items-start justify-between gap-4" style={card}>
              <div className="min-w-0">
                {editingName ? (
                  <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); act('name', () => api.patch('/teams', { name: nameDraft })).then(() => setEditingName(false)); }}>
                    <input autoFocus value={nameDraft} maxLength={80} onChange={(e) => setNameDraft(e.target.value)} aria-label="Team name"
                      className="px-3 py-1.5 rounded-lg text-sm text-white outline-none" style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)' }} />
                    <button className="px-3 py-1.5 rounded-lg text-xs font-bold" style={primaryBtn} disabled={busy === 'name'}>Save</button>
                    <button type="button" className="text-xs" style={muted} onClick={() => setEditingName(false)}>Cancel</button>
                  </form>
                ) : (
                  <h1 className="text-xl font-bold text-white flex items-center gap-2">
                    {team.name}
                    {isOwner && <button aria-label="Rename team" onClick={() => { setNameDraft(team.name); setEditingName(true); }} style={muted}><Pencil size={14} /></button>}
                  </h1>
                )}
                <p className="text-sm mt-1" style={muted}>
                  {team.plan_name} plan · billed {team.billing === 'annual' ? 'yearly' : 'monthly'} · {team.credits_per_seat.toLocaleString()} credits per seat each month
                  {!isOwner && data.owner?.name && <> · run by {data.owner.name}</>}
                </p>
              </div>
              {isOwner && (
                <button onClick={openBilling} disabled={busy === 'portal'} className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold"
                  style={{ background: 'rgba(2,151,222,0.12)', color: '#A9DDF7', border: '1px solid rgba(2,151,222,0.25)' }}>
                  <CreditCard size={13} /> {busy === 'portal' ? 'Opening…' : 'Billing & invoices'}
                </button>
              )}
            </div>

            {/* Member view */}
            {!isOwner && (
              <div className="rounded-2xl p-6 space-y-4" style={card}>
                <div className="flex items-center gap-2 text-sm text-white">
                  <CheckCircle2 size={16} style={{ color: data.my_status === 'active' ? '#86efac' : '#fca5a5' }} />
                  {data.my_status === 'active' ? 'Your seat is active' : 'Your seat is paused'}
                </div>
                {data.my_status === 'active' && (
                  <p className="text-sm" style={muted}>
                    {data.me.credits_remaining.toLocaleString()} of {data.me.credits_total.toLocaleString()} credits left this month
                    {data.me.reset_date && <> · refills {formatPlanDate(data.me.reset_date)}</>}
                  </p>
                )}
                <button
                  onClick={() => { if (window.confirm(`Leave ${team.name}? Your seat's credits go back to the team. Your decks stay yours.`)) act('leave', () => api.post('/teams/leave'), `You left ${team.name}.`); }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold" disabled={busy === 'leave'}
                  style={{ background: 'rgba(248,113,113,0.08)', color: '#f87171', border: '1px solid rgba(248,113,113,0.15)' }}>
                  {busy === 'leave' ? 'Leaving…' : 'Leave team'}
                </button>
              </div>
            )}

            {/* Owner: seats */}
            {isOwner && (
              <div className="grid md:grid-cols-2 gap-6">
                <div className="rounded-2xl p-6 space-y-4" style={card}>
                  <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'rgba(255,255,255,0.35)' }}>Seats</p>
                  <p className="text-white"><span className="text-3xl font-bold">{team.seats_used}</span><span style={muted}> of {team.seats} seats in use</span></p>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
                    <div className="h-full rounded-full" style={{ width: `${Math.min(100, (team.seats_used / team.seats) * 100)}%`, background: '#0297DE' }} />
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="inline-flex items-center rounded-xl overflow-hidden" style={{ border: '1px solid rgba(255,255,255,0.12)' }}>
                      <button aria-label="Fewer seats" className="w-9 h-9 flex items-center justify-center text-white disabled:opacity-30"
                        disabled={seatDraft <= Math.max(team.min_seats, team.seats_used)} onClick={() => setSeatDraft((n) => n - 1)}><Minus size={14} /></button>
                      <span className="w-12 text-center text-white font-semibold tabular-nums">{seatDraft}</span>
                      <button aria-label="More seats" className="w-9 h-9 flex items-center justify-center text-white disabled:opacity-30"
                        disabled={seatDraft >= team.max_seats} onClick={() => setSeatDraft((n) => n + 1)}><Plus size={14} /></button>
                    </div>
                    {seatDelta !== 0 && (
                      <button className="px-4 py-2 rounded-xl text-xs font-bold disabled:opacity-60" style={primaryBtn} disabled={busy === 'seats' || team.status !== 'active'}
                        onClick={() => act('seats', () => api.patch('/teams/seats', { seats: seatDraft }), `You now have ${seatDraft} seats.`)}>
                        {busy === 'seats' ? 'Updating…' : seatDelta > 0 ? `Add ${seatDelta} seat${seatDelta > 1 ? 's' : ''}` : `Remove ${-seatDelta} seat${seatDelta < -1 ? 's' : ''}`}
                      </button>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed" style={muted}>
                    {seatDelta > 0
                      ? `New seats are charged now, prorated for the rest of this ${team.billing === 'annual' ? 'year' : 'month'}, then ${money(team.renewal_seat_price)} per seat each ${team.billing === 'annual' ? 'year' : 'month'}.`
                      : seatDelta < 0
                        ? 'Fewer seats take effect on your next bill. There is no refund for the current period.'
                        : `Minimum ${team.min_seats} seats. You can't go below the seats in use.`}
                  </p>
                </div>

                <div className="rounded-2xl p-6 space-y-4" style={card}>
                  <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'rgba(255,255,255,0.35)' }}>Invite a teammate</p>
                  <form onSubmit={invite} className="flex gap-2">
                    <div className="flex-1 flex items-center gap-2 px-3 rounded-xl" style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}>
                      <Mail size={14} style={muted} />
                      <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" aria-label="Teammate email"
                        className="flex-1 bg-transparent py-2.5 text-sm text-white outline-none" disabled={free <= 0} />
                    </div>
                    <button className="flex items-center gap-1.5 px-4 rounded-xl text-xs font-bold disabled:opacity-50" style={primaryBtn} disabled={busy === 'invite' || free <= 0}>
                      {busy === 'invite' ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Invite
                    </button>
                  </form>
                  <p className="text-xs leading-relaxed" style={muted}>
                    {free > 0
                      ? `${free} seat${free > 1 ? 's' : ''} free. They get an email with a link and join with that address. An invite holds a seat until it's accepted, cancelled or expires (14 days).`
                      : 'All seats are taken. Add a seat to invite someone else.'}
                  </p>
                </div>
              </div>
            )}

            {/* Owner: members */}
            {isOwner && (
              <div className="rounded-2xl overflow-hidden" style={card}>
                <div className="px-6 py-4 text-xs font-semibold uppercase tracking-wider" style={{ color: 'rgba(255,255,255,0.35)', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                  Members
                </div>
                <ul>
                  {data.members.map((m) => (
                    <li key={m.id} className="px-6 py-3.5 flex flex-wrap items-center gap-3" style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                      <div className="flex-1 min-w-[180px]">
                        <p className="text-sm text-white">{m.name || m.email}{m.role === 'owner' && <span style={muted}> · Owner</span>}</p>
                        {m.name && <p className="text-xs" style={muted}>{m.email}</p>}
                      </div>
                      {m.status === 'active' && m.credits_total != null && (
                        <span className="text-xs tabular-nums" style={muted}>{m.credits_remaining.toLocaleString()} / {m.credits_total.toLocaleString()} credits</span>
                      )}
                      <Pill status={m.expired ? 'expired' : m.status} />
                      {m.role !== 'owner' && (
                        <div className="flex items-center gap-1">
                          {m.status === 'invited' && (
                            <button title="Resend invite" aria-label={`Resend invite to ${m.email}`} disabled={!!busy}
                              onClick={() => act(`resend:${m.id}`, () => api.post(`/teams/invites/${m.id}/resend`), `Invite resent to ${m.email}.`)}
                              className="p-2 rounded-lg hover:bg-white/5" style={muted}>
                              {busy === `resend:${m.id}` ? <Loader2 size={14} className="animate-spin" /> : <RotateCw size={14} />}
                            </button>
                          )}
                          <button
                            title={m.status === 'invited' ? 'Cancel invite' : 'Remove from team'}
                            aria-label={m.status === 'invited' ? `Cancel invite to ${m.email}` : `Remove ${m.name || m.email}`}
                            disabled={!!busy}
                            onClick={() => {
                              const msg = m.status === 'invited'
                                ? `Cancel the invite to ${m.email}?`
                                : `Remove ${m.name || m.email}? Their seat's credits go back to the team and they'll get an email. Their decks stay theirs.`;
                              if (window.confirm(msg)) act(`rm:${m.id}`, () => api.delete(`/teams/members/${m.id}`), m.status === 'invited' ? 'Invite cancelled.' : `${m.name || m.email} was removed.`);
                            }}
                            className="p-2 rounded-lg hover:bg-white/5" style={{ color: '#f87171' }}>
                            {busy === `rm:${m.id}` ? <Loader2 size={14} className="animate-spin" /> : <X size={14} />}
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Banner({ tone, title, text, action }) {
  const c = tone === 'error'
    ? { background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.25)', color: '#fca5a5' }
    : { background: 'rgba(252,115,77,0.08)', border: '1px solid rgba(252,115,77,0.3)', color: '#FFB49C' };
  return (
    <div className="rounded-xl px-4 py-3 flex flex-wrap items-center gap-3" style={c} role="status">
      <AlertTriangle size={16} />
      <div className="flex-1 min-w-[200px] text-sm"><b>{title}.</b> {text}</div>
      {action}
    </div>
  );
}
