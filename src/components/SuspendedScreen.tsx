import { Ban } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function SuspendedScreen() {
  const { profile, logout } = useAuth();

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl bg-[#0D1323] border border-rose-500/30 p-7 text-center space-y-4">
        <div className="mx-auto w-12 h-12 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400">
          <Ban className="w-6 h-6" />
        </div>
        <h1 className="font-display text-2xl font-bold text-white">Account Suspended</h1>
        <p className="text-sm text-slate-400">
          Player <span className="font-mono-num text-slate-200">{profile?.playerId}</span> has been temporarily suspended by an Arena Administrator.
        </p>
        <button
          type="button"
          onClick={logout}
          className="w-full rounded-xl bg-slate-800 hover:bg-slate-700 py-3 text-sm font-semibold text-white transition-colors min-h-[44px]"
        >
          Sign Out
        </button>
      </div>
    </div>
  );
}
