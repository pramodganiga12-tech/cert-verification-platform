import React from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Building,
  CheckCircle2,
  Lock,
  Search,
  LayoutDashboard,
  Users,
  Award,
  FileText,
  QrCode,
  FileSearch,
  History,
  Cpu,
  Boxes,
  Database,
  ArrowDown,
  Layers,
  Sparkles,
} from 'lucide-react';

export const ArchitectureTreeDiagram: React.FC = () => {
  return (
    <div className="w-full max-w-6xl mx-auto p-6 sm:p-8 bg-glass-card border border-glass rounded-3xl backdrop-blur-2xl shadow-2xl relative overflow-hidden space-y-8 font-sans">
      {/* Ambient background glow */}
      <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-96 h-96 bg-cyan-500/10 rounded-full blur-[140px] pointer-events-none" />
      <div className="absolute bottom-0 -left-20 w-80 h-80 bg-violet-500/10 rounded-full blur-[140px] pointer-events-none" />
      <div className="absolute bottom-0 -right-20 w-80 h-80 bg-emerald-500/10 rounded-full blur-[140px] pointer-events-none" />

      {/* Header */}
      <div className="text-center space-y-2 relative z-10">
        <div className="inline-flex items-center space-x-2 px-3.5 py-1 bg-cyan-500/10 border border-cyan-500/30 rounded-full text-cyan-300 text-xs font-mono-custom font-semibold">
          <Sparkles className="w-3.5 h-3.5" />
          <span>System Topology & Portal Segmentation</span>
        </div>
        <h2 className="text-2xl sm:text-3xl font-heading font-extrabold text-gradient-cyan tracking-tight">
          Platform Architecture & Verification Flow
        </h2>
        <p className="text-xs sm:text-sm text-slate-400 max-w-2xl mx-auto font-mono-custom">
          Separation of concerns between Academic Issuance Authority and Independent Credential Verification.
        </p>
      </div>

      {/* Root Node: CERTTRUST EVM */}
      <div className="flex flex-col items-center relative z-10">
        <div className="px-6 py-3.5 bg-gradient-to-r from-cyan-600 via-sky-600 to-violet-600 rounded-2xl shadow-xl shadow-cyan-500/25 border border-white/20 text-white flex items-center space-x-3 text-center">
          <ShieldCheck className="w-6 h-6 text-white shrink-0" />
          <div>
            <span className="text-sm sm:text-base font-heading font-extrabold tracking-widest uppercase block">
              CERTTRUST EVM
            </span>
            <span className="text-[10px] font-mono-custom text-cyan-200">
              Dual-Portal Trust Engine & Smart Contract Gateway
            </span>
          </div>
        </div>

        {/* Stem Line down from root */}
        <div className="w-0.5 h-8 bg-gradient-to-b from-cyan-500 to-sky-400 relative">
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
        </div>

        {/* Horizontal Splitting Bar */}
        <div className="w-full max-w-3xl h-0.5 bg-gradient-to-r from-cyan-500 via-sky-400 to-emerald-400 relative">
          <div className="absolute -top-1 left-0 w-2.5 h-2.5 rounded-full bg-cyan-400" />
          <div className="absolute -top-1 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400" />
        </div>
      </div>

      {/* Two Main Branches: Institution Portal (Left) vs Verifier Portal (Right) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 relative z-10">
        {/* ========================================================= */}
        {/* BRANCH 1: INSTITUTION PORTAL                              */}
        {/* ========================================================= */}
        <div className="flex flex-col items-center space-y-4 p-5 rounded-2xl bg-glass-elevated border border-cyan-500/30 hover:border-cyan-500/60 transition-all shadow-xl group">
          <div className="w-full flex items-center justify-between border-b border-cyan-500/20 pb-3">
            <div className="flex items-center space-x-2.5">
              <div className="p-2 bg-cyan-500/20 rounded-xl text-cyan-400 border border-cyan-500/30">
                <Building className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-heading font-bold text-white uppercase tracking-wider">
                  Institution Portal
                </h3>
                <p className="text-[10px] text-cyan-400 font-mono-custom">Issuance & Academic Authority</p>
              </div>
            </div>
            <Link
              to="/institution/login"
              className="text-[11px] font-mono-custom px-3 py-1 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 rounded-lg text-cyan-300 transition-colors"
            >
              Enter Portal &rarr;
            </Link>
          </div>

          {/* Node 1: Institution Login */}
          <Link
            to="/institution/login"
            className="w-full max-w-xs p-3 rounded-xl bg-glass border border-cyan-500/30 hover:border-cyan-400 text-center space-y-1 block hover:glow-cyan transition-all"
          >
            <div className="flex items-center justify-center space-x-2 text-xs font-semibold text-cyan-300">
              <Lock className="w-3.5 h-3.5" />
              <span>Institution Login</span>
            </div>
            <p className="text-[10px] text-slate-400 font-mono-custom">
              University Admin & Issuer Authentication
            </p>
          </Link>

          {/* Stem */}
          <div className="w-0.5 h-4 bg-cyan-500/50" />

          {/* Node 2: Admin Dashboard */}
          <Link
            to="/dashboard"
            className="w-full max-w-xs p-3 rounded-xl bg-cyan-950/40 border border-cyan-500/40 text-center space-y-1 block hover:border-cyan-300 transition-all"
          >
            <div className="flex items-center justify-center space-x-2 text-xs font-semibold text-white">
              <LayoutDashboard className="w-3.5 h-3.5 text-cyan-400" />
              <span>Admin Dashboard</span>
            </div>
            <p className="text-[10px] text-cyan-300 font-mono-custom">
              Credential metrics, issuance controls & activity
            </p>
          </Link>

          {/* Stem */}
          <div className="w-0.5 h-4 bg-cyan-500/50" />

          {/* Submodules: Students, Certificates, Audit */}
          <div className="w-full grid grid-cols-3 gap-2">
            <Link
              to="/dashboard/students"
              className="p-2.5 rounded-xl bg-glass-card border border-white/10 hover:border-cyan-400 text-center block space-y-1 transition-all group-hover:border-cyan-500/30"
            >
              <Users className="w-4 h-4 mx-auto text-cyan-400" />
              <div className="text-[11px] font-bold text-slate-200">Students</div>
              <div className="text-[9px] text-slate-400 font-mono-custom">Roster & CSV</div>
            </Link>

            <Link
              to="/dashboard/certificates"
              className="p-2.5 rounded-xl bg-glass-card border border-white/10 hover:border-cyan-400 text-center block space-y-1 transition-all group-hover:border-cyan-500/30"
            >
              <Award className="w-4 h-4 mx-auto text-cyan-400" />
              <div className="text-[11px] font-bold text-slate-200">Certificates</div>
              <div className="text-[9px] text-slate-400 font-mono-custom">Mint & Revoke</div>
            </Link>

            <Link
              to="/dashboard/audit"
              className="p-2.5 rounded-xl bg-glass-card border border-white/10 hover:border-cyan-400 text-center block space-y-1 transition-all group-hover:border-cyan-500/30"
            >
              <FileText className="w-4 h-4 mx-auto text-cyan-400" />
              <div className="text-[11px] font-bold text-slate-200">Audit</div>
              <div className="text-[9px] text-slate-400 font-mono-custom">System Logs</div>
            </Link>
          </div>

          {/* Stem down to Blockchain */}
          <div className="w-0.5 h-4 bg-cyan-500/50" />

          <div className="w-full max-w-xs p-2 rounded-xl bg-slate-900/80 border border-cyan-500/20 text-center">
            <div className="flex items-center justify-center space-x-1.5 text-cyan-400 text-[11px] font-mono-custom">
              <Boxes className="w-3.5 h-3.5" />
              <span>Blockchain Anchor</span>
            </div>
          </div>
        </div>

        {/* ========================================================= */}
        {/* BRANCH 2: VERIFIER PORTAL                                 */}
        {/* ========================================================= */}
        <div className="flex flex-col items-center space-y-4 p-5 rounded-2xl bg-glass-elevated border border-emerald-500/30 hover:border-emerald-500/60 transition-all shadow-xl group">
          <div className="w-full flex items-center justify-between border-b border-emerald-500/20 pb-3">
            <div className="flex items-center space-x-2.5">
              <div className="p-2 bg-emerald-500/20 rounded-xl text-emerald-400 border border-emerald-500/30">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-heading font-bold text-white uppercase tracking-wider">
                  Verifier Portal
                </h3>
                <p className="text-[10px] text-emerald-400 font-mono-custom">Employers, Recruiter & Public</p>
              </div>
            </div>
            <Link
              to="/verifier/login"
              className="text-[11px] font-mono-custom px-3 py-1 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 rounded-lg text-emerald-300 transition-colors"
            >
              Enter Portal &rarr;
            </Link>
          </div>

          {/* Node 1: Verifier Login */}
          <Link
            to="/verifier/login"
            className="w-full max-w-xs p-3 rounded-xl bg-glass border border-emerald-500/30 hover:border-emerald-400 text-center space-y-1 block hover:glow-emerald transition-all"
          >
            <div className="flex items-center justify-center space-x-2 text-xs font-semibold text-emerald-300">
              <Search className="w-3.5 h-3.5" />
              <span>Verifier Login</span>
            </div>
            <p className="text-[10px] text-slate-400 font-mono-custom">
              Enterprise Verifier & 1-Click Guest Access
            </p>
          </Link>

          {/* Stem */}
          <div className="w-0.5 h-4 bg-emerald-500/50" />

          {/* Node 2: Verification Dashboard */}
          <Link
            to="/verifier/dashboard"
            className="w-full max-w-xs p-3 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-center space-y-1 block hover:border-emerald-300 transition-all"
          >
            <div className="flex items-center justify-center space-x-2 text-xs font-semibold text-white">
              <LayoutDashboard className="w-3.5 h-3.5 text-emerald-400" />
              <span>Verification Dashboard</span>
            </div>
            <p className="text-[10px] text-emerald-300 font-mono-custom">
              Verification suite, live telemetry & stats
            </p>
          </Link>

          {/* Stem */}
          <div className="w-0.5 h-4 bg-emerald-500/50" />

          {/* Submodules: QR, ID/File, History */}
          <div className="w-full grid grid-cols-3 gap-2">
            <Link
              to="/verifier/qr"
              className="p-2.5 rounded-xl bg-glass-card border border-white/10 hover:border-emerald-400 text-center block space-y-1 transition-all group-hover:border-emerald-500/30"
            >
              <QrCode className="w-4 h-4 mx-auto text-emerald-400" />
              <div className="text-[11px] font-bold text-slate-200">QR Scan</div>
              <div className="text-[9px] text-slate-400 font-mono-custom">Camera / Code</div>
            </Link>

            <Link
              to="/verifier/verify"
              className="p-2.5 rounded-xl bg-glass-card border border-white/10 hover:border-emerald-400 text-center block space-y-1 transition-all group-hover:border-emerald-500/30"
            >
              <FileSearch className="w-4 h-4 mx-auto text-emerald-400" />
              <div className="text-[11px] font-bold text-slate-200">ID / File</div>
              <div className="text-[9px] text-slate-400 font-mono-custom">Hash & PDF</div>
            </Link>

            <Link
              to="/verifier/history"
              className="p-2.5 rounded-xl bg-glass-card border border-white/10 hover:border-emerald-400 text-center block space-y-1 transition-all group-hover:border-emerald-500/30"
            >
              <History className="w-4 h-4 mx-auto text-emerald-400" />
              <div className="text-[11px] font-bold text-slate-200">History</div>
              <div className="text-[9px] text-slate-400 font-mono-custom">Audit Proofs</div>
            </Link>
          </div>

          {/* Stem down to Verification Engine */}
          <div className="w-0.5 h-4 bg-emerald-500/50" />

          {/* Verification Engine Node */}
          <div className="w-full max-w-xs p-2 rounded-xl bg-slate-900/80 border border-emerald-500/30 text-center">
            <div className="flex items-center justify-center space-x-1.5 text-emerald-400 text-[11px] font-mono-custom font-semibold">
              <Cpu className="w-3.5 h-3.5" />
              <span>Verification Engine</span>
            </div>
            <p className="text-[9px] text-slate-400 font-mono-custom">
              SHA-256 Canonical Check & Merkle Verification
            </p>
          </div>
        </div>
      </div>

      {/* Convergence Bar: Merging to Smart Contract and IPFS */}
      <div className="flex flex-col items-center space-y-3 relative z-10 pt-2">
        {/* Horizontal joining bar */}
        <div className="w-full max-w-3xl h-0.5 bg-gradient-to-r from-cyan-500 via-sky-500 to-emerald-500 relative">
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-sky-400 animate-ping" />
        </div>

        {/* Stem down */}
        <div className="w-0.5 h-6 bg-sky-400" />

        {/* Smart Contract Node */}
        <div className="w-full max-w-md p-3.5 rounded-2xl bg-gradient-to-r from-cyan-950/80 via-slate-900 to-emerald-950/80 border border-sky-400/50 text-center shadow-xl space-y-1">
          <div className="flex items-center justify-center space-x-2 text-xs sm:text-sm font-heading font-extrabold text-white">
            <Boxes className="w-4 h-4 text-sky-400" />
            <span>Smart Contract (AcademicCertificate.sol)</span>
          </div>
          <p className="text-[10px] text-slate-400 font-mono-custom">
            Ethereum EVM Contract (Ganache / Sepolia) • OpenZeppelin AccessControl • Immutable Hash Registry
          </p>
        </div>

        {/* Stem down */}
        <div className="w-0.5 h-5 bg-sky-400" />

        {/* IPFS Node */}
        <div className="w-full max-w-xs p-3 rounded-2xl bg-slate-900/90 border border-violet-500/40 text-center shadow-lg space-y-0.5">
          <div className="flex items-center justify-center space-x-2 text-xs font-heading font-bold text-violet-300">
            <Database className="w-3.5 h-3.5 text-violet-400" />
            <span>IPFS Decentralized Storage</span>
          </div>
          <p className="text-[10px] text-slate-400 font-mono-custom">
            Encrypted Metadata Pinning & Content Addressing (CID)
          </p>
        </div>
      </div>
    </div>
  );
};
