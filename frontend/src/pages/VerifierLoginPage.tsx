import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  CheckCircle2,
  Lock,
  Mail,
  ArrowRight,
  Key,
  ShieldCheck,
  Search,
  Sparkles,
  Loader2,
  AlertCircle,
  Building,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AuthApiService } from '../services/authApi';
import { BlockchainScene3D } from '../components/3d/BlockchainScene3D';

export const VerifierLoginPage: React.FC = () => {
  const [email, setEmail] = useState<string>('verifier@globalhire.org');
  const [password, setPassword] = useState<string>('Verifier@2026');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { login } = useAuth();
  const navigate = useNavigate();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password || isLoading) return;

    setIsLoading(true);
    setErrorMsg(null);

    try {
      const data = await AuthApiService.login(email, password);
      login(data.accessToken, data.refreshToken, {
        ...data.user,
        role: 'VERIFIER',
      });
      setIsLoading(false);
      navigate('/verifier/dashboard');
    } catch (err: any) {
      setErrorMsg(err.message || 'Verification login failed. Please verify credentials.');
      setIsLoading(false);
    }
  };

  const handleGuestAccess = () => {
    login('demo-jwt-guest-verifier', 'demo-refresh-guest-verifier', {
      id: 'guest-verifier-001',
      email: 'public.verifier@certtrust.network',
      firstName: 'Public',
      lastName: 'Verifier',
      fullName: 'Authorized Public Verifier',
      role: 'VERIFIER',
      institutionId: null,
    });
    navigate('/verifier/dashboard');
  };

  const handleQuickFill = (presetEmail: string) => {
    setEmail(presetEmail);
    setPassword('Verifier@2026');
    setErrorMsg(null);
  };

  return (
    <div className="min-h-screen bg-[#05070d] text-slate-100 flex items-center justify-center p-4 sm:p-6 relative font-sans selection:bg-emerald-500 selection:text-black overflow-hidden">
      {/* 3D Animated Blockchain WebGL Canvas */}
      <BlockchainScene3D />

      {/* Ambient Neon Glow Orbs */}
      <div className="absolute top-1/4 -left-32 w-96 h-96 bg-emerald-500/10 rounded-full blur-[140px] pointer-events-none animate-pulse" />
      <div className="absolute bottom-1/4 -right-32 w-96 h-96 bg-teal-500/10 rounded-full blur-[140px] pointer-events-none animate-pulse" />

      {/* Glassmorphism Login Card */}
      <div className="w-full max-w-md bg-glass-elevated border border-emerald-500/30 rounded-3xl p-6 sm:p-8 shadow-2xl relative z-10 space-y-6 transform hover:scale-[1.005] transition-all duration-300">
        {/* Brand Header */}
        <div className="text-center space-y-3">
          <div className="inline-flex p-3.5 bg-gradient-to-tr from-emerald-500 via-teal-500 to-cyan-600 rounded-2xl shadow-xl shadow-emerald-500/25 text-white ring-4 ring-emerald-500/20">
            <CheckCircle2 className="w-8 h-8" />
          </div>

          <div>
            <div className="inline-block px-2.5 py-0.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 rounded-full text-[10px] font-mono-custom uppercase tracking-wider mb-2 font-bold">
              Independent Verifier Portal
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold font-heading text-white tracking-tight">
              Verifier Sign In
            </h1>
            <p className="text-xs text-slate-400 mt-1 font-mono-custom">
              Access the cryptographic verification suite, QR scanners, and audit reports.
            </p>
          </div>
        </div>

        {/* 1-Click Guest Verifier Instant Access */}
        <button
          type="button"
          onClick={handleGuestAccess}
          className="w-full py-3 px-4 bg-gradient-to-r from-emerald-500/20 via-teal-500/20 to-cyan-500/20 hover:from-emerald-500/30 hover:to-cyan-500/30 border border-emerald-500/40 hover:border-emerald-400 rounded-2xl text-xs font-semibold text-emerald-300 flex items-center justify-center space-x-2 transition-all shadow-lg glow-emerald group"
        >
          <UserCheck className="w-4 h-4 text-emerald-400 group-hover:scale-110 transition-transform" />
          <span>Instant Guest Access (No Password Required)</span>
          <ArrowRight className="w-3.5 h-3.5 text-emerald-400" />
        </button>

        <div className="relative flex py-1 items-center">
          <div className="flex-grow border-t border-white/10"></div>
          <span className="flex-shrink mx-3 text-[10px] uppercase font-mono-custom text-slate-500">
            Or Sign In With Enterprise Account
          </span>
          <div className="flex-grow border-t border-white/10"></div>
        </div>

        {/* Quick Demo Autofill */}
        <div className="p-3.5 bg-glass-card border border-glass rounded-2xl space-y-2">
          <div className="flex items-center space-x-1.5 text-xs text-emerald-400 font-semibold font-mono-custom">
            <Key className="w-3.5 h-3.5" />
            <span>Preset Verifier Credentials</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleQuickFill('verifier@globalhire.org')}
              className="px-2.5 py-1.5 btn-glass text-slate-300 hover:text-emerald-300 text-[11px] font-mono-custom rounded-xl text-center truncate"
            >
              Corporate Verifier
            </button>
            <button
              type="button"
              onClick={() => handleQuickFill('recruiter@techcorp.com')}
              className="px-2.5 py-1.5 btn-glass text-slate-300 hover:text-emerald-300 text-[11px] font-mono-custom rounded-xl text-center truncate"
            >
              HR / Recruiter
            </button>
          </div>
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <div className="p-3.5 bg-glass-card border border-glass-rose rounded-2xl flex items-start space-x-2 text-rose-300 text-xs font-medium">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Sign In Form */}
        <form onSubmit={handleLogin} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">Verifier Email</label>
            <div className="relative">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="verifier@globalhire.org"
                className="w-full bg-glass-input border border-glass focus:border-emerald-500 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-100 placeholder-slate-500 font-sans transition-all focus:ring-2 focus:ring-emerald-500/20 focus:glow-emerald"
              />
              <Mail className="absolute left-3.5 top-3 w-4 h-4 text-slate-500 pointer-events-none" />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">Access Key / Password</label>
            <div className="relative">
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full bg-glass-input border border-glass focus:border-emerald-500 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-100 placeholder-slate-500 font-sans transition-all focus:ring-2 focus:ring-emerald-500/20 focus:glow-emerald"
              />
              <Lock className="absolute left-3.5 top-3 w-4 h-4 text-slate-500 pointer-events-none" />
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-3 bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-600 hover:from-emerald-400 hover:to-cyan-500 text-black font-bold font-heading rounded-xl text-xs flex items-center justify-center space-x-2 disabled:opacity-50 mt-2 shadow-lg glow-emerald transition-all"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-black" />
                <span>Authenticating Verifier...</span>
              </>
            ) : (
              <>
                <span>Enter Verification Dashboard</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        {/* Portal Switcher Footnote */}
        <div className="pt-2 text-center border-t border-white/10 space-y-2">
          <Link
            to="/institution/login"
            className="inline-flex items-center space-x-1.5 text-xs text-cyan-400 hover:text-cyan-300 font-mono-custom transition-colors"
          >
            <Building className="w-3.5 h-3.5" />
            <span>Are you an Academic Issuer? Go to Institution Portal &rarr;</span>
          </Link>
          <p className="text-[10px] text-slate-500 font-mono-custom">
            Directly connected to AcademicCertificate EVM Contract & Local IPFS
          </p>
        </div>
      </div>
    </div>
  );
};
