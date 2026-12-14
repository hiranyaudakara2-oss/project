import { Ban } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function SuspendedScreen() {
  const { profile, logout } = useAuth();

  return (
    <div className="min-h-screen arena-backdrop text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-md glass-panel rounded-3xl border-rose-500/35 p-8 text-center space-y-4">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-500/12 border border-rose-500/35 flex items-center justify-center text-rose-400">
          <Ban className="w-6 h-6" />
        </div>
        <h1 className="font-display text-2xl font-bold text-white">Account Suspended</h1>
        <p className="text-sm text-slate-400 leading-relaxed">
          Player <span className="font-mono-num text-slate-200">{profile?.playerId}</span> has been temporarily suspended by an Arena Administrator.
        </p>
        <button
          type="button"
          onClick={logout}
          className="w-full rounded-xl glass-inset hover:border-white/20 py-3 text-sm font-semibold text-white transition-colors min-h-[46px] cursor-pointer"
        >
          Sign Out
        </button>
      </div>
    </div>
  );
}
