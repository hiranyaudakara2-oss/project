import { useState } from 'react';
import { motion } from 'motion/react';
import { ShieldCheck, Swords, Trophy, Zap } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { arenaAudio } from '../lib/audio';
import { BRAND_LOGO_URL, HERO_BANNER_URL } from '../lib/progression';

export function LoginScreen() {
  const { loginWithGoogle, authError } = useAuth();
  const [signingIn, setSigningIn] = useState(false);

  const handleGoogleLogin = async () => {
    arenaAudio.playClick();
    setSigningIn(true);
    try {
      await loginWithGoogle();
    } catch {
      // Handled via AuthContext authError state
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen arena-backdrop text-slate-100 flex flex-col lg:flex-row lg:items-stretch">
      {/* Left Hero Showcase */}
      <div className="relative lg:w-[54%] min-h-[300px] lg:min-h-screen overflow-hidden flex flex-col justify-end p-6 sm:p-10 lg:p-14 border-b lg:border-b-0 lg:border-r border-white/[0.08] bg-[#0B1221]">
        <img
          src={HERO_BANNER_URL}
          alt="TECH QUIZ ARENA esports stage"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover scale-[1.02]"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#070B14] via-[#070B14]/75 to-[#070B14]/25" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#070B14]/60 via-transparent to-transparent pointer-events-none" />

        <div className="relative z-10 max-w-xl space-y-5">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl overflow-hidden border border-cyan-400/40 bg-[#0B1221] shadow-[0_0_24px_rgba(6,182,212,0.28)] shrink-0">
              <img
                src={BRAND_LOGO_URL}
                alt="TECH QUIZ ARENA Emblem"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-cyan-400">
                Real-Time Competitive Quiz Platform
              </div>
              <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-white mt-0.5">
                TECH QUIZ <span className="text-cyan-400">ARENA</span>
              </h1>
            </div>
          </div>

          <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-lg">
            Test your engineering mastery in timed sprints, climb weekly ranked divisions, challenge rivals in live 1v1 rooms, and compete on global tournament podiums.
          </p>

          <div className="grid grid-cols-3 gap-3 pt-1">
            <div className="glass-panel rounded-2xl p-3.5">
              <Zap className="w-4 h-4 text-cyan-400 mb-2" />
              <div className="text-xs font-semibold text-white">Solo &amp; Ranked</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Weekly RP ladder</div>
            </div>
            <div className="glass-panel rounded-2xl p-3.5">
              <Swords className="w-4 h-4 text-blue-400 mb-2" />
              <div className="text-xs font-semibold text-white">Live 1v1 Rooms</div>
              <div className="text-[11px] text-slate-400 mt-0.5">6-digit invite sync</div>
            </div>
            <div className="glass-panel rounded-2xl p-3.5">
              <Trophy className="w-4 h-4 text-amber-400 mb-2" />
              <div className="text-xs font-semibold text-white">Tournaments</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Timed event podiums</div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Sign-In Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 lg:p-14">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-md glass-panel-accent rounded-3xl p-7 sm:p-8 space-y-6"
        >
          <div className="space-y-1.5">
            <div className="text-xs font-semibold uppercase tracking-widest text-cyan-400">
              Player Access
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
              Enter the Arena
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Sign in with Google to save your rank across devices, or jump straight into all game modes as a Guest.
            </p>
          </div>

          {authError && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
              {authError}
            </div>
          )}

          <div className="space-y-5">
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={signingIn}
              className="w-full min-h-[50px] flex items-center justify-center gap-3 rounded-xl bg-white hover:bg-slate-100 active:scale-[0.985] text-slate-900 font-semibold text-sm transition-all shadow-lg disabled:opacity-60 cursor-pointer"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              {signingIn ? 'Connecting Account...' : 'Continue with Google'}
            </button>

            <div className="relative flex py-0.5 items-center">
              <div className="flex-grow border-t border-white/[0.08]" />
              <span className="flex-shrink mx-3 text-[11px] font-medium text-slate-500 uppercase tracking-wider">
                or play instantly
              </span>
              <div className="flex-grow border-t border-white/[0.08]" />
            </div>

            <GuestPlaySection />
          </div>

          <div className="pt-3 border-t border-white/[0.08] flex items-center gap-2.5 text-xs text-slate-400">
            <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>Open Guest Access · Real-time cloud sync with Google</span>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

function GuestPlaySection() {
  const { enterAsGuest } = useAuth();
  const [nickname, setNickname] = useState('CyberVisitor');
  const [loading, setLoading] = useState(false);

  const handleGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    arenaAudio.playClick();
    setLoading(true);
    try {
      await enterAsGuest(nickname);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleGuest} className="space-y-3">
      <div>
        <label htmlFor="guest-nickname" className="block text-xs font-semibold text-slate-300 mb-1.5">
          Guest Display Name
        </label>
        <input
          id="guest-nickname"
          type="text"
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          maxLength={30}
          placeholder="Enter your nickname..."
          className="w-full glass-inset rounded-xl px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none min-h-[46px]"
        />
      </div>
      <button
        type="submit"
        disabled={loading}
        className="w-full min-h-[48px] rounded-xl btn-arena-primary text-sm font-semibold text-white cursor-pointer disabled:opacity-60"
      >
        {loading ? 'Entering Arena...' : 'Enter Arena as Guest'}
      </button>
    </form>
  );
}
