import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { User, Briefcase, Zap, Building2, ArrowLeft, CheckCircle2, Loader2, Crown, CreditCard, Calendar, Trash2, AlertTriangle, KeyRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import api from '../api/client';
import { SkeletonBlock, SkeletonText } from '../components/Skeleton';

const INDUSTRIES = ['Technology', 'Finance', 'Healthcare', 'Education', 'Marketing', 'Design', 'Consulting', 'Real Estate', 'Media', 'Other'];
const USE_CASES = ['Investor pitches', 'Sales decks', 'Internal reports', 'Client proposals', 'Educational content', 'Product demos', 'Conference talks', 'Other'];

function PlanBadge({ plan }) {
  const styles = {
    free:   { bg: 'rgba(255,255,255,0.07)', color: 'rgba(255,255,255,0.5)', label: 'Free' },
    basic:  { bg: 'rgba(2,151,222,0.15)',  color: '#A9DDF7', label: 'Basic' },
    pro:    { bg: 'rgba(0,240,255,0.12)',   color: '#00F0FF', label: 'Pro' },
    ultra:  { bg: 'rgba(251,191,36,0.15)',  color: '#FCD34D', label: 'Ultra' },
    ultra1: { bg: 'rgba(251,191,36,0.15)',  color: '#FCD34D', label: 'Ultra 1' },
    ultra2: { bg: 'rgba(251,191,36,0.15)',  color: '#FCD34D', label: 'Ultra 2' },
    ultra3: { bg: 'rgba(251,191,36,0.15)',  color: '#FCD34D', label: 'Ultra 3' },
    ultra4: { bg: 'rgba(251,191,36,0.15)',  color: '#FCD34D', label: 'Ultra 4' },
    team:   { bg: 'rgba(2,151,222,0.15)',   color: '#A9DDF7', label: 'Team' },
    scale:  { bg: 'rgba(2,151,222,0.15)',   color: '#A9DDF7', label: 'Scale' },
  };
  const s = styles[plan] || styles.free;
  return (
    <span className="text-xs font-bold px-2.5 py-1 rounded-lg" style={{ background: s.bg, color: s.color }}>
      {s.label}
    </span>
  );
}

export default function Profile() {
  const { user, logout, deleteAccount, setAuthUser, forgotPassword, resetPassword } = useAuth();
  const navigate = useNavigate();

  const [name, setName]         = useState('');
  const [bio, setBio]           = useState('');
  const [company, setCompany]   = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [useCase, setUseCase]   = useState('');
  const [industry, setIndustry] = useState('');

  const [email, setEmail] = useState('');
  const [nameError,  setNameError]  = useState('');

  const [sub, setSub]     = useState(null);
  const [plan, setPlan]   = useState(null);
  const [saving, setSaving]   = useState(false);
  const [saved, setSaved]     = useState(false);
  const [loading, setLoading] = useState(true);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Change-password flow: 'closed' → 'verify' (confirm current) → 'new' (set new).
  // Forgot branch (for users who don't remember their current password):
  // 'verify' → 'forgot' (emailed code + new password, no current password needed).
  const [pwStep, setPwStep] = useState('closed');
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwSaved, setPwSaved] = useState(false);
  const [pwCode, setPwCode] = useState('');
  const [pwNote, setPwNote] = useState('');

  function resetPwFlow() {
    setPwStep('closed');
    setCurrentPw(''); setNewPw(''); setConfirmPw(''); setPwCode('');
    setPwError(''); setPwNote(''); setPwBusy(false);
  }

  // Forgot-password branch: email a reset code to the signed-in user's own
  // address, then let them set a new password with that code instead of their
  // (forgotten) current one.
  async function handleForgotCurrentPw() {
    setPwError('');
    setPwNote('');
    setPwBusy(true);
    try {
      const data = await forgotPassword(user.email);
      setPwStep('forgot');
      setPwCode(''); setNewPw(''); setConfirmPw('');
      setPwNote(
        data.devCode
          ? `Email delivery isn't configured — your code is ${data.devCode}`
          : `We emailed a reset code to ${user.email}. Enter it below to set a new password.`
      );
    } catch (err) {
      setPwError(err.response?.data?.error || 'Could not send a reset code. Please try again.');
    } finally {
      setPwBusy(false);
    }
  }

  async function handleResetPw(e) {
    e.preventDefault();
    setPwError('');
    if (newPw.length < 8) { setPwError('New password must be at least 8 characters.'); return; }
    if (newPw !== confirmPw) { setPwError('New passwords do not match.'); return; }
    setPwBusy(true);
    try {
      await resetPassword(user.email, pwCode.trim(), newPw);
      resetPwFlow();
      setPwSaved(true);
      setTimeout(() => setPwSaved(false), 3000);
    } catch (err) {
      setPwError(err.response?.data?.error || 'Could not reset your password. Please try again.');
    } finally {
      setPwBusy(false);
    }
  }

  async function handleVerifyCurrentPw(e) {
    e.preventDefault();
    setPwError('');
    setPwBusy(true);
    try {
      await api.post('/auth/verify-password', { password: currentPw });
      setPwStep('new');
    } catch (err) {
      setPwError(err.response?.data?.error || 'Could not verify your password. Please try again.');
    } finally {
      setPwBusy(false);
    }
  }

  async function handleChangePw(e) {
    e.preventDefault();
    setPwError('');
    if (newPw.length < 8) { setPwError('New password must be at least 8 characters.'); return; }
    if (newPw !== confirmPw) { setPwError('New passwords do not match.'); return; }
    setPwBusy(true);
    try {
      await api.post('/auth/change-password', { currentPassword: currentPw, newPassword: newPw });
      resetPwFlow();
      setPwSaved(true);
      setTimeout(() => setPwSaved(false), 3000);
    } catch (err) {
      setPwError(err.response?.data?.error || 'Could not change your password. Please try again.');
    } finally {
      setPwBusy(false);
    }
  }

  useEffect(() => {
    Promise.all([
      api.get('/auth/profile'),
      api.get('/billing/subscription'),
    ]).then(([profileRes, billingRes]) => {
      const p = profileRes.data;
      setName(p.name || '');
      setEmail(p.email || '');
      setBio(p.profile_data?.bio || '');
      setCompany(p.profile_data?.company || '');
      setJobTitle(p.profile_data?.jobTitle || '');
      setUseCase(p.profile_data?.useCase || '');
      setIndustry(p.profile_data?.industry || '');
      setSub(billingRes.data.subscription);
      setPlan(billingRes.data.plan);
    }).catch(() => {}).finally(() => setLoading(false));
  }, []);

  async function handleDelete() {
    setDeleting(true);
    try {
      await deleteAccount();
      navigate('/login');
    } catch {
      alert('Could not delete account. Please try again.');
    } finally {
      setDeleting(false);
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    // Optimistic — reflect the new name in the app shell (nav/greeting) and show
    // the "saved" confirmation immediately; roll back if the request fails.
    const prevUser = user;
    setAuthUser?.({ ...user, name });
    setSaved(true);
    try {
      await api.put('/auth/profile', { name, bio, company, jobTitle, useCase, industry });
      try { localStorage.setItem('hb_user', JSON.stringify({ ...user, name })); } catch {}
      setTimeout(() => setSaved(false), 3000);
    } catch {
      setSaved(false);
      setAuthUser?.(prevUser);
      alert('Could not save profile. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  function formatDate(iso) {
    if (!iso) return null;
    return new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  }

  const creditsLeft   = sub ? sub.credits_remaining : null;
  const creditsTotal  = plan ? plan.credits : null;
  const creditsPct    = creditsTotal > 0 ? Math.min(100, Math.round((creditsLeft / creditsTotal) * 100)) : 0;
  const periodEnd     = sub?.current_period_end ? formatDate(sub.current_period_end) : null;
  const nextPayment   = sub?.next_payment_date   ? formatDate(sub.next_payment_date)  : null;
  const pendingPlan   = sub?.pending_plan;
  const isPaid        = sub?.plan && sub.plan !== 'free';
  const isCancelled   = sub?.status === 'cancelled' || sub?.status === 'canceled';
  // Stripe keeps status 'active' until the period actually ends after a portal cancellation
  const isCancelling  = isPaid && !isCancelled && !!sub?.cancel_at_period_end;

  return (
    <div className="min-h-screen" style={{ background: '#0A0A0B' }}>
      {/* Header */}
      <div className="border-b" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center gap-4">
          <button
            onClick={() => navigate('/dashboard')}
            className="flex items-center gap-2 text-sm font-medium transition-opacity hover:opacity-70"
            style={{ color: 'rgba(255,255,255,0.5)' }}
          >
            <ArrowLeft size={16} /> Dashboard
          </button>
          <span style={{ color: 'rgba(255,255,255,0.15)' }}>/</span>
          <span className="text-sm font-medium text-white">Profile</span>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-6 py-10">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Left — subscription card skeleton */}
            <div className="md:col-span-1 space-y-4">
              <div className="rounded-2xl p-5" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                <div className="flex items-center justify-between mb-4">
                  <SkeletonBlock width={90} height={12} radius={6} />
                  <SkeletonBlock width={56} height={22} radius={11} />
                </div>
                <SkeletonBlock width="100%" height={6} radius={3} className="mb-4" />
                <SkeletonText lines={2} widths={['70%', '50%']} />
              </div>
            </div>
            {/* Right — profile form skeleton */}
            <div className="md:col-span-2 space-y-4">
              <div className="rounded-2xl p-6" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                <SkeletonBlock width={140} height={18} radius={6} className="mb-6" />
                <div className="space-y-5">
                  {[0, 1, 2, 3].map(i => (
                    <div key={i} className="space-y-2">
                      <SkeletonBlock width={100} height={12} radius={6} />
                      <SkeletonBlock width="100%" height={40} radius={10} />
                    </div>
                  ))}
                  <SkeletonBlock width={120} height={40} radius={10} />
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">

            {/* Left — subscription card */}
            <div className="md:col-span-1 space-y-4">
              {/* Plan card */}
              <div className="rounded-2xl p-5" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                <div className="flex items-center justify-between mb-4">
                  <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'rgba(255,255,255,0.35)' }}>Your plan</span>
                  <PlanBadge plan={sub?.plan || 'free'} />
                </div>

                {creditsLeft !== null && creditsTotal !== null && (
                  <div className="mb-4">
                    <div className="flex justify-between text-xs mb-1.5" style={{ color: 'rgba(255,255,255,0.4)' }}>
                      <span>Credits</span>
                      <span style={{ color: creditsPct <= 20 ? '#f87171' : '#A9DDF7' }}>
                        {creditsLeft.toLocaleString()} / {creditsTotal.toLocaleString()}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.06)' }}>
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${creditsPct}%`,
                          background: creditsPct <= 20
                            ? 'linear-gradient(90deg, #f87171 0%, #fca5a5 100%)'
                            : 'linear-gradient(90deg, #0297DE 0%, #00F0FF 100%)',
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* Subscription timing */}
                <div className="space-y-2 text-xs" style={{ color: 'rgba(255,255,255,0.4)' }}>
                  {isPaid && isCancelled && periodEnd && (
                    <div className="flex items-start gap-2">
                      <Calendar size={12} className="mt-0.5 flex-shrink-0" style={{ color: '#f87171' }} />
                      <span style={{ color: '#f87171' }}>Cancelled — access ends <span className="font-semibold">{periodEnd}</span></span>
                    </div>
                  )}
                  {isCancelling && periodEnd && (
                    <div className="flex items-start gap-2">
                      <Calendar size={12} className="mt-0.5 flex-shrink-0" style={{ color: '#f87171' }} />
                      <span style={{ color: '#f87171' }}>
                        Cancelled — enjoy <span className="font-semibold capitalize">{sub.plan}</span> benefits until <span className="font-semibold">{periodEnd}</span>
                      </span>
                    </div>
                  )}
                  {isPaid && !isCancelled && !isCancelling && periodEnd && (
                    <div className="flex items-start gap-2">
                      <Calendar size={12} className="mt-0.5 flex-shrink-0" style={{ color: '#0297DE' }} />
                      <span>
                        {pendingPlan
                          ? <>On <span className="text-white/70 capitalize">{sub.plan}</span> until <span className="text-white/70">{periodEnd}</span>, then switches to <span className="text-white/70 capitalize">{pendingPlan}</span></>
                          : <>On <span className="text-white/70 capitalize">{sub.plan}</span> plan until <span className="text-white/70">{periodEnd}</span></>
                        }
                      </span>
                    </div>
                  )}
                  {nextPayment && !pendingPlan && !isCancelled && !isCancelling && (
                    <div className="flex items-start gap-2">
                      <CreditCard size={12} className="mt-0.5 flex-shrink-0" style={{ color: '#00F0FF' }} />
                      <span>Next payment on <span className="text-white/70">{nextPayment}</span></span>
                    </div>
                  )}
                  {!isPaid && (
                    <div className="flex items-start gap-2">
                      <Zap size={12} className="mt-0.5 flex-shrink-0" style={{ color: '#f59e0b' }} />
                      <span>Free plan — <button onClick={() => navigate('/#pricing')} className="underline" style={{ color: '#A9DDF7' }}>upgrade to unlock more</button></span>
                    </div>
                  )}
                </div>

                <button
                  onClick={() => navigate('/#pricing')}
                  className="w-full mt-4 py-2.5 rounded-xl text-xs font-bold transition-opacity hover:opacity-80"
                  style={{ background: 'rgba(2,151,222,0.15)', color: '#A9DDF7', border: '1px solid rgba(2,151,222,0.2)' }}
                >
                  {isPaid ? 'Manage subscription' : 'View plans'}
                </button>
              </div>

              {/* Quick stats */}
              <div className="rounded-2xl p-5" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                <p className="text-xs font-semibold uppercase tracking-wider mb-3" style={{ color: 'rgba(255,255,255,0.35)' }}>Account</p>
                <div className="space-y-2 text-xs" style={{ color: 'rgba(255,255,255,0.5)' }}>
                  <div className="flex justify-between">
                    <span>Email</span>
                    <span className="text-white/70 truncate ml-3 max-w-[140px]">{user?.email}</span>
                  </div>
                </div>
                <button
                  onClick={() => { logout(); navigate('/login'); }}
                  className="w-full mt-4 py-2 rounded-xl text-xs font-semibold transition-opacity hover:opacity-70"
                  style={{ background: 'rgba(248,113,113,0.08)', color: '#f87171', border: '1px solid rgba(248,113,113,0.15)' }}
                >
                  Sign out
                </button>
                <button
                  onClick={() => setShowDeleteModal(true)}
                  className="w-full mt-2 py-2 rounded-xl text-xs font-semibold transition-opacity hover:opacity-70 flex items-center justify-center gap-1.5"
                  style={{ background: 'transparent', color: 'rgba(248,113,113,0.5)', border: '1px solid rgba(248,113,113,0.1)' }}
                >
                  <Trash2 size={11} /> Delete account
                </button>
              </div>
            </div>

            {/* Right — profile form */}
            <div className="md:col-span-2 space-y-6">
              <div className="rounded-2xl p-6" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                <div className="flex items-center gap-3 mb-6">
                  <div className="w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm text-white flex-shrink-0"
                       style={{ background: 'linear-gradient(135deg, #0297DE 0%, #00F0FF 100%)' }}>
                    {(name || user?.name || 'U').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <p className="font-semibold text-white text-sm">{name || user?.name}</p>
                    <p className="text-xs" style={{ color: 'rgba(255,255,255,0.4)' }}>Optional — helps personalise your experience</p>
                  </div>
                </div>

                <form onSubmit={handleSave} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1.5" style={{ color: 'rgba(255,255,255,0.5)' }}>Display name</label>
                    <input
                      value={name} onChange={e => setName(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl text-sm text-white outline-none transition-all"
                      style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}
                      placeholder="Your name"
                      onFocus={() => setNameError('')}
                      onBlur={() => { if (!name.trim()) setNameError("Name can't be empty."); }}
                    />
                    {nameError && (
                      <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: '#ef4444', marginTop: 4 }}>{nameError}</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold mb-1.5" style={{ color: 'rgba(255,255,255,0.5)' }}>Email</label>
                    {/* Email is the account identifier and is intentionally not editable here. */}
                    <input
                      type="email"
                      value={email}
                      readOnly
                      disabled
                      className="w-full px-4 py-2.5 rounded-xl text-sm outline-none transition-all cursor-not-allowed"
                      style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', color: 'rgba(255,255,255,0.4)' }}
                      placeholder="your@email.com"
                    />
                    <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: 'rgba(255,255,255,0.3)', marginTop: 4 }}>
                      Your email is used to sign in and can't be changed.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold mb-1.5" style={{ color: 'rgba(255,255,255,0.5)' }}>Bio <span style={{ color: 'rgba(255,255,255,0.25)' }}>(optional)</span></label>
                    <textarea
                      value={bio} onChange={e => setBio(e.target.value)}
                      rows={2}
                      className="w-full px-4 py-2.5 rounded-xl text-sm text-white outline-none transition-all resize-none"
                      style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}
                      placeholder="A short bio about you..."
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold mb-1.5" style={{ color: 'rgba(255,255,255,0.5)' }}>Company <span style={{ color: 'rgba(255,255,255,0.25)' }}>(optional)</span></label>
                      <input
                        value={company} onChange={e => setCompany(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-xl text-sm text-white outline-none"
                        style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}
                        placeholder="Company name"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1.5" style={{ color: 'rgba(255,255,255,0.5)' }}>Job title <span style={{ color: 'rgba(255,255,255,0.25)' }}>(optional)</span></label>
                      <input
                        value={jobTitle} onChange={e => setJobTitle(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-xl text-sm text-white outline-none"
                        style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}
                        placeholder="Your role"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold mb-1.5" style={{ color: 'rgba(255,255,255,0.5)' }}>Industry <span style={{ color: 'rgba(255,255,255,0.25)' }}>(optional)</span></label>
                      <select
                        value={industry} onChange={e => setIndustry(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-xl text-sm text-white outline-none"
                        style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}
                      >
                        <option value="" style={{ background: '#1a1a2e' }}>Select industry</option>
                        {INDUSTRIES.map(i => <option key={i} value={i} style={{ background: '#1a1a2e' }}>{i}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1.5" style={{ color: 'rgba(255,255,255,0.5)' }}>Main use case <span style={{ color: 'rgba(255,255,255,0.25)' }}>(optional)</span></label>
                      <select
                        value={useCase} onChange={e => setUseCase(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-xl text-sm text-white outline-none"
                        style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}
                      >
                        <option value="" style={{ background: '#1a1a2e' }}>Select use case</option>
                        {USE_CASES.map(u => <option key={u} value={u} style={{ background: '#1a1a2e' }}>{u}</option>)}
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 pt-2">
                    <button
                      type="submit"
                      disabled={saving || !!nameError}
                      className="px-6 py-2.5 rounded-xl text-sm font-bold text-white transition-opacity hover:opacity-80 disabled:opacity-50 flex items-center gap-2"
                      style={{ background: 'linear-gradient(135deg, #0297DE 0%, #00F0FF 100%)' }}
                    >
                      {saving ? <Loader2 size={14} className="animate-spin" /> : null}
                      Save profile
                    </button>
                    {saved && (
                      <motion.span
                        initial={{ opacity: 0, x: -4 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}
                        className="flex items-center gap-1.5 text-sm font-medium"
                        style={{ color: '#34D399' }}
                      >
                        <CheckCircle2 size={14} /> Saved
                      </motion.span>
                    )}
                  </div>
                </form>
              </div>

              {/* Change password */}
              <div className="rounded-2xl p-6" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                <div className="flex items-center gap-3 mb-1">
                  <div className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0"
                       style={{ background: 'rgba(2,151,222,0.12)', border: '1px solid rgba(2,151,222,0.2)' }}>
                    <KeyRound size={16} style={{ color: '#A9DDF7' }} />
                  </div>
                  <div>
                    <p className="font-semibold text-white text-sm">Password</p>
                    <p className="text-xs" style={{ color: 'rgba(255,255,255,0.4)' }}>Change the password you use to sign in</p>
                  </div>
                </div>

                {pwStep === 'closed' && (
                  <div className="flex items-center gap-3 mt-4">
                    <button
                      onClick={() => { setPwSaved(false); setPwStep('verify'); }}
                      className="px-5 py-2.5 rounded-xl text-sm font-semibold transition-opacity hover:opacity-80"
                      style={{ background: 'rgba(2,151,222,0.15)', color: '#A9DDF7', border: '1px solid rgba(2,151,222,0.2)' }}
                    >
                      Change password
                    </button>
                    {pwSaved && (
                      <motion.span
                        initial={{ opacity: 0, x: -4 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}
                        className="flex items-center gap-1.5 text-sm font-medium"
                        style={{ color: '#34D399' }}
                      >
                        <CheckCircle2 size={14} /> Password updated
                      </motion.span>
                    )}
                  </div>
                )}

                {pwStep === 'verify' && (
                  <form onSubmit={handleVerifyCurrentPw} className="space-y-4 mt-4">
                    <div>
                      <label className="block text-xs font-semibold mb-1.5" style={{ color: 'rgba(255,255,255,0.5)' }}>Current password</label>
                      <input
                        type="password"
                        autoComplete="current-password"
                        value={currentPw} onChange={e => setCurrentPw(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-xl text-sm text-white outline-none transition-all"
                        style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}
                        placeholder="Enter your current password"
                        autoFocus
                      />
                    </div>
                    {pwError && (
                      <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: '#ef4444' }}>{pwError}</p>
                    )}
                    <div className="flex items-center gap-3">
                      <button
                        type="submit"
                        disabled={pwBusy || !currentPw}
                        className="px-5 py-2.5 rounded-xl text-sm font-bold text-white transition-opacity hover:opacity-80 disabled:opacity-50 flex items-center gap-2"
                        style={{ background: 'linear-gradient(135deg, #0297DE 0%, #00F0FF 100%)' }}
                      >
                        {pwBusy ? <Loader2 size={14} className="animate-spin" /> : null}
                        Continue
                      </button>
                      <button
                        type="button"
                        onClick={resetPwFlow}
                        className="px-5 py-2.5 rounded-xl text-sm font-semibold transition-opacity hover:opacity-70"
                        style={{ background: 'rgba(255,255,255,0.07)', color: 'rgba(255,255,255,0.6)' }}
                      >
                        Cancel
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={handleForgotCurrentPw}
                      disabled={pwBusy}
                      className="text-xs underline transition-opacity hover:opacity-70 disabled:opacity-50"
                      style={{ fontFamily: 'Inter, sans-serif', color: '#A9DDF7' }}
                    >
                      Forgot your password? Email me a reset code instead
                    </button>
                  </form>
                )}

                {pwStep === 'forgot' && (
                  <form onSubmit={handleResetPw} className="space-y-4 mt-4">
                    {pwNote && (
                      <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: 'rgba(255,255,255,0.5)' }}>{pwNote}</p>
                    )}
                    <div>
                      <label className="block text-xs font-semibold mb-1.5" style={{ color: 'rgba(255,255,255,0.5)' }}>Reset code</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        value={pwCode}
                        onChange={e => setPwCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        className="w-full px-4 py-2.5 rounded-xl text-sm text-white outline-none transition-all tracking-[0.3em]"
                        style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}
                        placeholder="6-digit code"
                        autoFocus
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1.5" style={{ color: 'rgba(255,255,255,0.5)' }}>New password</label>
                      <input
                        type="password"
                        autoComplete="new-password"
                        value={newPw} onChange={e => setNewPw(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-xl text-sm text-white outline-none transition-all"
                        style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}
                        placeholder="At least 8 characters"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1.5" style={{ color: 'rgba(255,255,255,0.5)' }}>Confirm new password</label>
                      <input
                        type="password"
                        autoComplete="new-password"
                        value={confirmPw} onChange={e => setConfirmPw(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-xl text-sm text-white outline-none transition-all"
                        style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}
                        placeholder="Re-enter your new password"
                      />
                    </div>
                    {pwError && (
                      <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: '#ef4444' }}>{pwError}</p>
                    )}
                    <div className="flex items-center gap-3">
                      <button
                        type="submit"
                        disabled={pwBusy || pwCode.length < 6 || !newPw || !confirmPw}
                        className="px-5 py-2.5 rounded-xl text-sm font-bold text-white transition-opacity hover:opacity-80 disabled:opacity-50 flex items-center gap-2"
                        style={{ background: 'linear-gradient(135deg, #0297DE 0%, #00F0FF 100%)' }}
                      >
                        {pwBusy ? <Loader2 size={14} className="animate-spin" /> : null}
                        Reset password
                      </button>
                      <button
                        type="button"
                        onClick={resetPwFlow}
                        className="px-5 py-2.5 rounded-xl text-sm font-semibold transition-opacity hover:opacity-70"
                        style={{ background: 'rgba(255,255,255,0.07)', color: 'rgba(255,255,255,0.6)' }}
                      >
                        Cancel
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={handleForgotCurrentPw}
                      disabled={pwBusy}
                      className="text-xs underline transition-opacity hover:opacity-70 disabled:opacity-50"
                      style={{ fontFamily: 'Inter, sans-serif', color: '#A9DDF7' }}
                    >
                      Resend code
                    </button>
                  </form>
                )}

                {pwStep === 'new' && (
                  <form onSubmit={handleChangePw} className="space-y-4 mt-4">
                    <div>
                      <label className="block text-xs font-semibold mb-1.5" style={{ color: 'rgba(255,255,255,0.5)' }}>New password</label>
                      <input
                        type="password"
                        autoComplete="new-password"
                        value={newPw} onChange={e => setNewPw(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-xl text-sm text-white outline-none transition-all"
                        style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}
                        placeholder="At least 8 characters"
                        autoFocus
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1.5" style={{ color: 'rgba(255,255,255,0.5)' }}>Confirm new password</label>
                      <input
                        type="password"
                        autoComplete="new-password"
                        value={confirmPw} onChange={e => setConfirmPw(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-xl text-sm text-white outline-none transition-all"
                        style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}
                        placeholder="Re-enter your new password"
                      />
                    </div>
                    {pwError && (
                      <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: '#ef4444' }}>{pwError}</p>
                    )}
                    <div className="flex items-center gap-3">
                      <button
                        type="submit"
                        disabled={pwBusy || !newPw || !confirmPw}
                        className="px-5 py-2.5 rounded-xl text-sm font-bold text-white transition-opacity hover:opacity-80 disabled:opacity-50 flex items-center gap-2"
                        style={{ background: 'linear-gradient(135deg, #0297DE 0%, #00F0FF 100%)' }}
                      >
                        {pwBusy ? <Loader2 size={14} className="animate-spin" /> : null}
                        Update password
                      </button>
                      <button
                        type="button"
                        onClick={resetPwFlow}
                        className="px-5 py-2.5 rounded-xl text-sm font-semibold transition-opacity hover:opacity-70"
                        style={{ background: 'rgba(255,255,255,0.07)', color: 'rgba(255,255,255,0.6)' }}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Delete account modal */}
      <AnimatePresence>
        {showDeleteModal && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            style={{ background: 'rgba(0,0,0,0.75)' }}
            onClick={e => { if (e.target === e.currentTarget) setShowDeleteModal(false); }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md rounded-2xl p-6"
              style={{ background: '#141416', border: '1px solid rgba(248,113,113,0.2)' }}
            >
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                     style={{ background: 'rgba(248,113,113,0.12)', border: '1px solid rgba(248,113,113,0.2)' }}>
                  <AlertTriangle size={18} style={{ color: '#f87171' }} />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">Delete account</h3>
                  <p className="text-xs" style={{ color: 'rgba(255,255,255,0.4)' }}>This is permanent and cannot be undone</p>
                </div>
              </div>

              <p className="text-sm mb-5" style={{ color: 'rgba(255,255,255,0.55)' }}>
                All your presentations, credits, and billing data will be permanently deleted. If you have an active subscription, cancel it first via <button onClick={() => { setShowDeleteModal(false); navigate('/#pricing'); }} className="underline" style={{ color: '#A9DDF7' }}>Manage subscription</button> before deleting.
              </p>

              <div className="mb-5">
                <label className="block text-xs font-semibold mb-2" style={{ color: 'rgba(255,255,255,0.4)' }}>
                  Type <span className="text-white font-bold">DELETE</span> to confirm
                </label>
                <input
                  value={deleteConfirm}
                  onChange={e => setDeleteConfirm(e.target.value)}
                  placeholder="DELETE"
                  className="w-full px-4 py-2.5 rounded-xl text-sm text-white outline-none"
                  style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(248,113,113,0.25)' }}
                />
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => { setShowDeleteModal(false); setDeleteConfirm(''); }}
                  className="flex-1 py-2.5 rounded-xl text-sm font-semibold transition-opacity hover:opacity-70"
                  style={{ background: 'rgba(255,255,255,0.07)', color: 'rgba(255,255,255,0.6)' }}
                >
                  Cancel
                </button>
                <button
                  onClick={handleDelete}
                  disabled={deleteConfirm !== 'DELETE' || deleting}
                  className="flex-1 py-2.5 rounded-xl text-sm font-bold transition-opacity hover:opacity-80 disabled:opacity-30 flex items-center justify-center gap-2"
                  style={{ background: 'rgba(248,113,113,0.15)', color: '#f87171', border: '1px solid rgba(248,113,113,0.25)' }}
                >
                  {deleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                  Delete my account
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
