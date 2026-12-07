import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Users, Loader2, AlertTriangle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import api from '../api/client';

// Landing spot for an invite email link (/team/join?token=…). Works signed out:
// the token is remembered (INVITE_KEY) and App sends the person back here once
// they've signed in or created their account.
export const INVITE_KEY = 'hb_team_invite';

const card = { background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' };
const muted = { color: 'rgba(255,255,255,0.55)' };
const primaryBtn = { background: '#0297DE', color: '#02070A' };

export default function TeamJoin() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user, loading: authLoading, logout, refreshSubscription } = useAuth();
  const token = params.get('token') || '';
  const [invite, setInvite] = useState(null);
  const [error, setError] = useState('');
  const [wrongAccount, setWrongAccount] = useState(false);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    if (!token) { setError('This invite link is incomplete. Open it again from the email.'); return; }
    try { localStorage.setItem(INVITE_KEY, token); } catch { /* private mode */ }
    api.get(`/teams/invite/${encodeURIComponent(token)}`)
      .then(({ data }) => {
        setInvite(data.invite);
        if (data.invite.problem) { setError(data.invite.problem); forget(); }
      })
      .catch((err) => { setError(err.response?.data?.error || 'This invite is no longer valid.'); forget(); });
  }, [token]);

  function forget() {
    try { localStorage.removeItem(INVITE_KEY); } catch { /* ignore */ }
  }

  async function accept() {
    setJoining(true);
    setError('');
    const join = (extra = {}) => api.post('/teams/join', { token, ...extra });
    try {
      try {
        await join();
      } catch (err) {
        const body = err.response?.data;
        if (body?.code !== 'PERSONAL_PLAN_ACTIVE' || !window.confirm(`${body.error}\n\nJoin the team?`)) throw err;
        await join({ replace_personal: true });
      }
      forget();
      await refreshSubscription?.();
      navigate('/team', { replace: true });
    } catch (err) {
      const body = err.response?.data;
      if (body?.code === 'WRONG_ACCOUNT') setWrongAccount(true);
      setError(body?.error || 'Could not join the team. Please try again.');
      setJoining(false);
    }
  }

  const signedIn = !!user;
  return (
    <div className="min-h-screen flex items-center justify-center px-6" style={{ background: '#0A0C0E' }}>
      <div className="w-full max-w-md rounded-2xl p-8 space-y-5 text-center" style={card}>
        <Users size={30} className="mx-auto" style={{ color: '#0297DE' }} />
        {!invite && !error && <Loader2 size={20} className="animate-spin mx-auto" style={muted} />}
        {invite && (
          <>
            <h1 className="text-xl font-bold text-white">Join {invite.team_name}</h1>
            <p className="text-sm leading-relaxed" style={muted}>
              {invite.inviter_name || 'Your teammate'} invited <b className="text-white">{invite.email}</b> to the {invite.plan_name} plan.
              Your seat comes with {invite.credits_per_seat?.toLocaleString()} credits every month and your own decks.
            </p>
          </>
        )}
        {error && (
          <div className="rounded-xl px-4 py-3 text-sm flex items-start gap-2 text-left" role="alert"
            style={{ background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.25)', color: '#fca5a5' }}>
            <AlertTriangle size={15} className="mt-0.5 flex-shrink-0" /> <span>{error}</span>
          </div>
        )}

        {invite && !invite.problem && !authLoading && (
          signedIn ? (
            wrongAccount ? (
              <button onClick={() => { logout(); navigate('/login'); }} className="w-full py-3 rounded-xl text-sm font-bold" style={primaryBtn}>
                Sign in with {invite.email}
              </button>
            ) : (
              <button onClick={accept} disabled={joining} className="w-full py-3 rounded-xl text-sm font-bold disabled:opacity-60" style={primaryBtn}>
                {joining ? 'Joining…' : 'Accept invite'}
              </button>
            )
          ) : (
            <div className="space-y-2">
              <Link to="/login?mode=signup" className="block w-full py-3 rounded-xl text-sm font-bold" style={primaryBtn}>Create an account</Link>
              <Link to="/login" className="block w-full py-3 rounded-xl text-sm font-semibold text-white" style={{ border: '1px solid rgba(255,255,255,0.15)' }}>
                I already have an account
              </Link>
              <p className="text-xs" style={muted}>Use {invite.email}. You'll come back here to accept.</p>
            </div>
          )
        )}
        {(error && !invite?.email) && <Link to="/dashboard" className="text-sm underline" style={muted}>Go to HyperBeing</Link>}
      </div>
    </div>
  );
}
