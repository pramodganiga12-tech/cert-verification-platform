import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  Activity,
  Award,
  Lock,
  BookOpen,
  Layers,
  LayoutDashboard,
  Users,
  FileText,
  LogOut,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const Navbar: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isAuthenticated, logout } = useAuth();

  const isInstitutionDashboard =
    location.pathname.startsWith('/dashboard') ||
    location.pathname.startsWith('/institution') ||
    (isAuthenticated && user?.role !== 'VERIFIER');

  const handleLogout = () => {
    logout();
    navigate('/institution/login');
  };

  // Middle Navigation Links:
  // If in Institution Dashboard, show Institution modules (Overview, Certificates, Students, Audit).
  // Otherwise, show public links (Gateway Architecture, Student Wallet, How It Works).
  // Verifier Portal is completely removed as requested.
  const navLinks = isInstitutionDashboard
    ? [
        { label: 'Overview', path: '/dashboard', icon: LayoutDashboard },
        { label: 'Certificates', path: '/dashboard/certificates', icon: Award },
        { label: 'Students', path: '/dashboard/students', icon: Users },
        { label: 'Audit Logs', path: '/dashboard/audit', icon: FileText },
      ]
    : [
        { label: 'Gateway Architecture', path: '/', icon: Layers },
        { label: 'Student Wallet', path: '/wallet', icon: Award },
        { label: 'How It Works', path: '/how-it-works', icon: BookOpen },
      ];

  return (
    <header className="sticky top-0 z-50 bg-glass border-b border-white/10 backdrop-blur-2xl">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-20">
          {/* Logo & Institution Branding */}
          <Link to="/" className="flex items-center space-x-3.5 group">
            <div className="p-3 bg-gradient-to-tr from-cyan-500 via-sky-500 to-violet-600 rounded-2xl shadow-xl shadow-cyan-500/20 text-white group-hover:scale-105 transition-transform duration-300 ring-2 ring-cyan-500/40">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="text-lg sm:text-xl font-heading font-extrabold tracking-wide text-gradient-cyan">
                  CertTrust EVM
                </span>
                <span className="text-[10px] font-mono-custom px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 font-bold uppercase">
                  {isInstitutionDashboard ? 'Institution Admin' : 'Academic EVM'}
                </span>
              </div>
              <p className="text-[11px] font-mono-custom text-slate-400">
                Shree Devi Institute of Technology
              </p>
            </div>
          </Link>

          {/* Navigation Links */}
          <div className="flex items-center space-x-3 sm:space-x-4">
            <nav className="hidden lg:flex items-center space-x-1 font-mono-custom text-xs">
              {navLinks.map((link) => {
                const Icon = link.icon;
                const isActive = location.pathname === link.path;
                return (
                  <Link
                    key={link.path}
                    to={link.path}
                    className={`px-3.5 py-2 rounded-xl flex items-center space-x-2 transition-all duration-200 ${
                      isActive
                        ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/40 shadow-lg shadow-cyan-500/20'
                        : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                    }`}
                  >
                    <Icon className="w-4 h-4 text-cyan-400" />
                    <span>{link.label}</span>
                  </Link>
                );
              })}
            </nav>

            {/* Right Action Controls: Tailored by Portal Context */}
            {isInstitutionDashboard ? (
              /* Institution Admin View: NO Verifier Portal link, only Institution Admin profile & Sign Out */
              <div className="flex items-center space-x-3">
                <div className="hidden sm:flex items-center space-x-2 px-3 py-1.5 bg-glass-card border border-glass rounded-xl text-xs font-mono-custom">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="text-slate-300 font-bold">{user?.role || 'ADMIN'}</span>
                </div>

                <button
                  onClick={handleLogout}
                  className="px-3.5 py-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 rounded-xl text-xs font-semibold flex items-center space-x-1.5 transition-all"
                >
                  <LogOut className="w-3.5 h-3.5 text-rose-400" />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              /* Public / Landing View: Portal Entry Points */
              <div className="flex items-center space-x-3">
                <Link
                  to="/verifier/login"
                  className="px-3.5 sm:px-4 py-2 bg-gradient-to-r from-emerald-500/20 to-teal-500/20 hover:from-emerald-500/30 hover:to-teal-500/30 border border-emerald-500/40 hover:border-emerald-400 text-emerald-300 rounded-xl text-xs font-semibold flex items-center space-x-1.5 transition-all shadow-md glow-emerald"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Verifier Portal</span>
                </Link>

                <Link
                  to="/institution/login"
                  className="btn-futuristic px-3.5 sm:px-4 py-2 rounded-xl text-xs flex items-center space-x-1.5"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Institution Portal</span>
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
