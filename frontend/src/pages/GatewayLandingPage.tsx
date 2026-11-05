import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { ArchitectureTreeDiagram } from '../components/ArchitectureTreeDiagram';
import { BlockchainScene3D } from '../components/3d/BlockchainScene3D';
import {
  ShieldCheck,
  Building,
  CheckCircle2,
  Lock,
  Search,
  ArrowRight,
  Sparkles,
  Award,
  Users,
  FileText,
  QrCode,
  FileSearch,
  History,
  Cpu,
  Layers,
} from 'lucide-react';

export const GatewayLandingPage: React.FC = () => {
  const [quickSearchId, setQuickSearchId] = useState<string>('');

  return (
    <div className="min-h-screen bg-[#05070d] text-slate-100 flex flex-col font-sans relative overflow-x-hidden selection:bg-cyan-500 selection:text-black">
      {/* 3D WebGL Rotating Blockchain Canvas */}
      <BlockchainScene3D />

      {/* Top Ticker Banner */}
      <div className="bg-gradient-to-r from-cyan-600 via-sky-600 to-emerald-600 text-white text-[11px] font-heading font-bold uppercase tracking-wider py-1.5 px-4 text-center overflow-hidden whitespace-nowrap z-50 shadow-lg">
        <span>
          CertTrust EVM • Dual-Portal Architecture • Institution Admin Portal & Verifier System • AICTE & VTU Approved
        </span>
      </div>

      <Navbar />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-16 relative z-10">
        {/* Hero Section */}
        <div className="text-center space-y-4 max-w-3xl mx-auto pt-6">
          <div className="inline-flex items-center space-x-2 px-4 py-1.5 rounded-full bg-gradient-to-r from-cyan-500/10 via-sky-500/10 to-emerald-500/10 border border-cyan-500/30 text-cyan-300 text-xs font-mono-custom font-semibold shadow-lg">
            <ShieldCheck className="w-4 h-4 text-cyan-400" />
            <span className="tracking-widest uppercase font-bold">CERTTRUST EVM</span>
          </div>

          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-heading font-extrabold text-white tracking-tight leading-tight">
            What do you want to access?
          </h1>

          <p className="text-xs sm:text-sm text-slate-400 font-mono-custom max-w-xl mx-auto">
            Choose your authorized portal to manage academic degree credentials or conduct real-time blockchain verifications.
          </p>
        </div>

        {/* Dual Portal Hero Gateways (Split Cards matching image flow) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-5xl mx-auto">
          {/* PORTAL 1: INSTITUTION PORTAL */}
          <div className="p-8 bg-glass-card hover:bg-glass-elevated border border-cyan-500/40 hover:border-cyan-400 rounded-3xl backdrop-blur-2xl shadow-2xl space-y-6 transition-all duration-300 group relative overflow-hidden flex flex-col justify-between hover:glow-cyan">
            <div className="absolute top-0 right-0 w-48 h-48 bg-cyan-500/10 rounded-full blur-[80px] pointer-events-none group-hover:bg-cyan-500/20 transition-all" />

            <div className="space-y-4 relative z-10">
              <div className="flex items-center justify-between">
                <div className="p-3.5 bg-gradient-to-tr from-cyan-500 to-sky-600 rounded-2xl shadow-xl shadow-cyan-500/20 text-white ring-2 ring-cyan-500/30 group-hover:scale-105 transition-transform">
                  <Building className="w-7 h-7" />
                </div>
                <span className="px-3 py-1 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/30 text-[11px] font-mono-custom font-bold uppercase tracking-wider">
                  Academic Authority
                </span>
              </div>

              <div>
                <h2 className="text-2xl font-heading font-extrabold text-white tracking-wide uppercase group-hover:text-cyan-300 transition-colors">
                  INSTITUTION PORTAL
                </h2>
                <p className="text-xs sm:text-sm text-cyan-300/90 font-mono-custom mt-2 font-semibold">
                  For universities & authorized issuers
                </p>
                <p className="text-xs text-slate-400 font-mono-custom mt-1 leading-relaxed">
                  Enroll students, batch-mint cryptographic credentials, and manage on-chain revocation registries.
                </p>
              </div>

              <div className="space-y-2 pt-2">
                <div className="flex items-center space-x-2 text-xs font-mono-custom text-slate-300">
                  <Users className="w-4 h-4 text-cyan-400" />
                  <span>Student Directory & Bulk CSV Roster Import</span>
                </div>
                <div className="flex items-center space-x-2 text-xs font-mono-custom text-slate-300">
                  <Award className="w-4 h-4 text-cyan-400" />
                  <span>Smart Contract Certificate Issuance & Revocation</span>
                </div>
                <div className="flex items-center space-x-2 text-xs font-mono-custom text-slate-300">
                  <FileText className="w-4 h-4 text-cyan-400" />
                  <span>Cryptographic Ledger & Compliance Audit Logs</span>
                </div>
              </div>
            </div>

            <div className="pt-4 relative z-10">
              <Link
                to="/institution/login"
                className="w-full py-3.5 px-6 bg-gradient-to-r from-cyan-500 via-sky-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-black font-heading font-extrabold uppercase tracking-widest rounded-2xl text-xs flex items-center justify-center space-x-2 shadow-lg glow-cyan transition-all group-hover:scale-[1.02]"
              >
                <Lock className="w-4 h-4" />
                <span>[ LOGIN ]</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>

          {/* PORTAL 2: VERIFIER PORTAL */}
          <div className="p-8 bg-glass-card hover:bg-glass-elevated border border-emerald-500/40 hover:border-emerald-400 rounded-3xl backdrop-blur-2xl shadow-2xl space-y-6 transition-all duration-300 group relative overflow-hidden flex flex-col justify-between hover:glow-emerald">
            <div className="absolute top-0 right-0 w-48 h-48 bg-emerald-500/10 rounded-full blur-[80px] pointer-events-none group-hover:bg-emerald-500/20 transition-all" />

            <div className="space-y-4 relative z-10">
              <div className="flex items-center justify-between">
                <div className="p-3.5 bg-gradient-to-tr from-emerald-500 to-teal-600 rounded-2xl shadow-xl shadow-emerald-500/20 text-white ring-2 ring-emerald-500/30 group-hover:scale-105 transition-transform">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <span className="px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 text-[11px] font-mono-custom font-bold uppercase tracking-wider">
                  Verification Suite
                </span>
              </div>

              <div>
                <h2 className="text-2xl font-heading font-extrabold text-white tracking-wide uppercase group-hover:text-emerald-300 transition-colors">
                  VERIFIER PORTAL
                </h2>
                <p className="text-xs sm:text-sm text-emerald-300/90 font-mono-custom mt-2 font-semibold">
                  For employers & certificate verifiers
                </p>
                <p className="text-xs text-slate-400 font-mono-custom mt-1 leading-relaxed">
                  Verify academic credentials via optical QR camera scan, Certificate ID, or PDF drag-and-drop.
                </p>
              </div>

              <div className="space-y-2 pt-2">
                <div className="flex items-center space-x-2 text-xs font-mono-custom text-slate-300">
                  <QrCode className="w-4 h-4 text-emerald-400" />
                  <span>Optical QR Camera & Image Scanner</span>
                </div>
                <div className="flex items-center space-x-2 text-xs font-mono-custom text-slate-300">
                  <FileSearch className="w-4 h-4 text-emerald-400" />
                  <span>Certificate ID, SHA-256 Hash & PDF File Match</span>
                </div>
                <div className="flex items-center space-x-2 text-xs font-mono-custom text-slate-300">
                  <History className="w-4 h-4 text-emerald-400" />
                  <span>Verification Audit History & Printable Receipts</span>
                </div>
              </div>
            </div>

            <div className="pt-4 relative z-10">
              <Link
                to="/verifier/login"
                className="w-full py-3.5 px-6 bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-black font-heading font-extrabold uppercase tracking-widest rounded-2xl text-xs flex items-center justify-center space-x-2 shadow-lg glow-emerald transition-all group-hover:scale-[1.02]"
              >
                <Search className="w-4 h-4" />
                <span>[ LOGIN ]</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </div>

        {/* System Architecture Tree Diagram Component (matching the diagram image) */}
        <ArchitectureTreeDiagram />

        {/* Quick Instant Verification Lookup Bar */}
        <div className="w-full max-w-4xl mx-auto p-6 bg-glass-card border border-glass rounded-3xl backdrop-blur-xl shadow-xl space-y-4">
          <div className="text-center space-y-1">
            <h3 className="text-base font-heading font-bold text-white flex items-center justify-center space-x-2">
              <ShieldCheck className="w-4 h-4 text-cyan-400" />
              <span>Fast Public Check</span>
            </h3>
            <p className="text-xs text-slate-400 font-mono-custom">
              Have a Certificate ID ready? Test the verification engine right now without logging in.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={quickSearchId}
              onChange={(e) => setQuickSearchId(e.target.value)}
              placeholder="e.g. CERT-2026-VUNIV-A1667359 or CERT-2026-0001"
              className="flex-1 bg-glass-input border border-glass focus:border-cyan-500 rounded-xl px-4 py-3 text-xs text-slate-100 placeholder-slate-500 font-mono-custom transition-all focus:ring-2 focus:ring-cyan-500/20"
            />
            <Link
              to={quickSearchId.trim() ? `/verifier/verify?id=${encodeURIComponent(quickSearchId.trim())}` : '/verifier/verify'}
              className="px-6 py-3 bg-cyan-500 hover:bg-cyan-400 text-black font-bold font-heading rounded-xl text-xs flex items-center justify-center space-x-2 shrink-0 shadow-lg glow-cyan transition-all"
            >
              <span>Instant Verify</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
};
