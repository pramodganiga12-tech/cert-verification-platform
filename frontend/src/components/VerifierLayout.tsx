import React from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  CheckCircle2,
  LayoutDashboard,
  QrCode,
  FileSearch,
  History,
  LogOut,
  Building,
  Activity,
  Cpu,
  Layers,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BlockchainScene3D } from './3d/BlockchainScene3D';

interface VerifierLayoutProps {
  children: React.ReactNode;
  activeTab: 'dashboard' | 'qr' | 'verify' | 'history';
}

export const VerifierLayout: React.FC<VerifierLayoutProps> = ({ children, activeTab }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/verifier/login');
  };

  const navItems = [
    { id: 'dashboard', label: 'Verification Dashboard', icon: LayoutDashboard, path: '/verifier/dashboard' },
    { id: 'qr', label: 'QR Scanner', icon: QrCode, path: '/verifier/qr' },
    { id: 'verify', label: 'ID / File Verification', icon: FileSearch, path: '/verifier/verify' },
    { id: 'history', label: 'Verification History', icon: History, path: '/verifier/history' },
  ];

  return (
    <div className="min-h-screen bg-[#05070d] text-slate-100 flex font-sans selection:bg-emerald-500 selection:text-black relative overflow-hidden">
      {/* Persistent 3D WebGL Background */}
      <BlockchainScene3D />

      {/* Glassmorphism Verifier Sidebar */}
      <aside className="w-64 bg-glass-sidebar border-r border-emerald-500/20 flex flex-col justify-between p-4 shrink-0 relative z-10">
        <div className="space-y-6">
          {/* Brand Header */}
          <div className="flex items-center space-x-3 px-2 py-2">
            <div className="p-2.5 bg-gradient-to-tr from-emerald-500 via-teal-500 to-cyan-600 rounded-2xl shadow-xl shadow-emerald-500/20 text-white ring-2 ring-emerald-500/30">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <span className="text-base font-heading font-bold text-white block tracking-wide">
                CertTrust EVM
              </span>
              <span className="text-[10px] text-emerald-400 font-mono-custom font-semibold uppercase tracking-wider">
                Verifier Portal
              </span>
            </div>
          </div>

          {/* Navigation Links */}
          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <Link
                  key={item.id}
                  to={item.path}
                  className={`flex items-center space-x-3 px-3.5 py-3 rounded-xl text-xs font-semibold transition-all ${
                    isActive
                      ? 'bg-glass-card border border-emerald-500/40 text-emerald-300 shadow-lg glow-emerald'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${isActive ? 'text-emerald-400' : ''}`} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* User Info & Footer Actions */}
        <div className="space-y-4 pt-4 border-t border-white/10">
          {/* Engine Status */}
          <div className="flex items-center space-x-2 px-3 py-2 text-[11px] font-mono-custom text-slate-400 bg-glass-card rounded-xl border border-glass">
            <Cpu className="w-3.5 h-3.5 text-emerald-400" />
            <span>Verification Engine:</span>
            <span className="text-emerald-400 font-bold">Online</span>
          </div>

          <div className="p-3 bg-glass-card rounded-2xl border border-glass space-y-1">
            <p className="text-xs font-bold text-slate-200 truncate">
              {user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || 'Guest Verifier'}
            </p>
            <p className="text-[11px] text-slate-400 truncate">{user?.email || 'verifier@certtrust.network'}</p>
            <div className="mt-1 inline-block px-2 py-0.5 bg-emerald-500/10 text-emerald-400 text-[10px] rounded-lg font-mono-custom font-bold border border-emerald-500/20">
              {user?.role || 'VERIFIER'}
            </div>
          </div>

          <div className="space-y-1">
            <Link
              to="/institution/login"
              className="w-full flex items-center justify-between px-3 py-2 text-cyan-400 hover:bg-cyan-500/10 text-xs font-medium rounded-lg transition-colors"
            >
              <div className="flex items-center space-x-2">
                <Building className="w-4 h-4" />
                <span>Institution Portal</span>
              </div>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>

            <Link
              to="/"
              className="w-full flex items-center space-x-2 px-3 py-2 text-slate-400 hover:text-white text-xs font-medium rounded-lg transition-colors"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Platform Gateway</span>
            </Link>

            <button
              onClick={handleLogout}
              className="w-full flex items-center space-x-2 px-3 py-2 text-rose-400 hover:bg-rose-500/10 text-xs font-semibold rounded-lg transition-all"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 relative z-10">
        <main className="flex-1 p-6 sm:p-8 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
};
