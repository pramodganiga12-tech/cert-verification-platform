import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { VerifierLayout } from '../components/VerifierLayout';
import {
  History,
  Search,
  Download,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Trash2,
  Filter,
  FileText,
  Calendar,
  Layers,
  ArrowRight,
} from 'lucide-react';

interface VerifierHistoryItem {
  id: string;
  certificateId: string;
  studentName: string;
  institutionName: string;
  status: 'AUTHENTIC' | 'REVOKED' | 'TAMPERED' | string;
  timestamp: string;
  txHash: string;
  canonicalHash: string;
}

const defaultSeedHistory: VerifierHistoryItem[] = [
  {
    id: 'audit-001',
    certificateId: 'CERT-2026-VUNIV-A1667359',
    studentName: 'Rahul Verma',
    institutionName: 'Shree Devi Institute of Technology',
    status: 'AUTHENTIC',
    timestamp: new Date(Date.now() - 1000 * 60 * 25).toISOString(),
    txHash: '0x8f2d93e1b74a3f18e9c20a84b5c71d3e91a0b5c71d3e91a0b5c71d3e91a0b5c7',
    canonicalHash: '5f604d1fa9f54748911b1509c1f949ef036db653cec54538ac1ebd2076ff4014',
  },
  {
    id: 'audit-002',
    certificateId: 'CERT-2026-0001',
    studentName: 'Alice Verifier',
    institutionName: 'Shree Devi Institute of Technology',
    status: 'AUTHENTIC',
    timestamp: new Date(Date.now() - 1000 * 60 * 180).toISOString(),
    txHash: '0x3c9e1208fb6d71c89012a9e3d8f7a6b5c4d3e2f10987654321fedcba09876543',
    canonicalHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  },
  {
    id: 'audit-003',
    certificateId: 'CERT-2026-REVOKED-009',
    studentName: 'Marcus Vance',
    institutionName: 'Metropolitan Technical Institute',
    status: 'REVOKED',
    timestamp: new Date(Date.now() - 1000 * 60 * 60 * 24).toISOString(),
    txHash: '0x7b1a2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef',
    canonicalHash: '9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a8b',
  },
];

export const VerifierHistoryPage: React.FC = () => {
  const [historyItems, setHistoryItems] = useState<VerifierHistoryItem[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedItem, setSelectedItem] = useState<VerifierHistoryItem | null>(null);

  useEffect(() => {
    try {
      const stored = localStorage.getItem('cert_verifier_history');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setHistoryItems(parsed);
          return;
        }
      }
      // Populate defaults
      setHistoryItems(defaultSeedHistory);
      localStorage.setItem('cert_verifier_history', JSON.stringify(defaultSeedHistory));
    } catch {
      setHistoryItems(defaultSeedHistory);
    }
  }, []);

  const handleClearHistory = () => {
    if (window.confirm('Are you sure you want to clear your local verification history?')) {
      localStorage.removeItem('cert_verifier_history');
      setHistoryItems([]);
      setSelectedItem(null);
    }
  };

  const handleExportCSV = () => {
    if (historyItems.length === 0) return;
    const headers = ['Certificate ID', 'Candidate Name', 'Institution', 'Status', 'Timestamp', 'Tx Hash', 'Canonical Hash'];
    const rows = historyItems.map((item) => [
      item.certificateId,
      `"${item.studentName}"`,
      `"${item.institutionName}"`,
      item.status,
      item.timestamp,
      item.txHash,
      item.canonicalHash,
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `verifier_audit_log_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const filteredItems = historyItems.filter((item) => {
    const matchesSearch =
      item.studentName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.certificateId.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.canonicalHash.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesStatus = statusFilter === 'ALL' || item.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <VerifierLayout activeTab="history">
      <div className="space-y-8 max-w-6xl mx-auto font-sans">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 p-6 bg-glass-card border border-emerald-500/30 rounded-3xl backdrop-blur-xl shadow-xl">
          <div className="space-y-1">
            <div className="inline-flex items-center space-x-2 px-3 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 text-[11px] font-mono-custom font-semibold border border-emerald-500/20">
              <History className="w-3.5 h-3.5" />
              <span>Verifier Portal &bull; Verification Log Records</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-heading font-extrabold text-white">
              Verification Audit History
            </h1>
            <p className="text-xs text-slate-400 font-mono-custom">
              Permanent session records of credentials verified by your verifier profile with cryptographic receipts.
            </p>
          </div>

          <div className="flex items-center space-x-2.5">
            <button
              onClick={handleExportCSV}
              disabled={historyItems.length === 0}
              className="px-4 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 rounded-xl text-xs font-semibold flex items-center space-x-2 transition-all disabled:opacity-40"
            >
              <Download className="w-4 h-4 text-emerald-400" />
              <span>Export CSV</span>
            </button>
            <button
              onClick={handleClearHistory}
              disabled={historyItems.length === 0}
              className="px-3 py-2 bg-glass hover:bg-rose-500/20 text-rose-400 border border-glass rounded-xl text-xs font-semibold transition-all disabled:opacity-40"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-3 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by Candidate Name, Certificate ID, or SHA-256 Hash..."
              className="w-full bg-glass-input border border-glass focus:border-emerald-500 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-100 placeholder-slate-500 font-sans transition-all focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div className="flex items-center space-x-2">
            {['ALL', 'AUTHENTIC', 'REVOKED'].map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-2 rounded-xl text-xs font-mono-custom transition-all ${
                  statusFilter === st
                    ? 'bg-emerald-500/20 border border-emerald-500/50 text-emerald-300 font-bold'
                    : 'bg-glass border border-glass text-slate-400 hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {/* Audit Records Table */}
        <div className="bg-glass-card border border-glass rounded-3xl overflow-hidden shadow-2xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-sans">
              <thead className="bg-slate-900/60 border-b border-white/10 text-slate-400 font-mono-custom text-[11px] uppercase">
                <tr>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Candidate / Student</th>
                  <th className="py-3 px-4">Certificate ID</th>
                  <th className="py-3 px-4">Issuing Authority</th>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500 font-mono-custom">
                      No verification audit records match your filters.
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item) => (
                    <tr key={item.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {item.status === 'AUTHENTIC' ? (
                          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[10px] font-mono-custom font-bold">
                            <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                            <span>AUTHENTIC</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/30 text-[10px] font-mono-custom font-bold">
                            <AlertTriangle className="w-3 h-3 text-rose-400" />
                            <span>REVOKED</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-slate-100 whitespace-nowrap">
                        {item.studentName}
                      </td>
                      <td className="py-3.5 px-4 font-mono-custom text-slate-300 whitespace-nowrap">
                        {item.certificateId}
                      </td>
                      <td className="py-3.5 px-4 text-slate-400 whitespace-nowrap">
                        {item.institutionName}
                      </td>
                      <td className="py-3.5 px-4 text-slate-400 font-mono-custom text-[11px] whitespace-nowrap">
                        {new Date(item.timestamp).toLocaleString()}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <button
                          onClick={() => setSelectedItem(item)}
                          className="px-2.5 py-1 bg-glass hover:bg-white/10 text-cyan-400 border border-glass rounded-lg text-[11px] font-mono-custom transition-colors"
                        >
                          View Receipt &rarr;
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Modal: Verification Cryptographic Proof Receipt */}
        {selectedItem && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
            <div className="w-full max-w-xl bg-slate-900 border border-emerald-500/40 rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl relative">
              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <div className="flex items-center space-x-2.5">
                  <div className="p-2 bg-emerald-500/20 text-emerald-400 rounded-xl">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-heading font-bold text-white">Cryptographic Verification Receipt</h3>
                    <p className="text-[11px] text-emerald-400 font-mono-custom">EVM State Root Timestamped Proof</p>
                  </div>
                </div>
                <button
                  onClick={() => setSelectedItem(null)}
                  className="text-slate-400 hover:text-white text-sm font-mono-custom"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-3 font-mono-custom text-xs">
                <div className="p-3 bg-glass-card rounded-xl border border-glass space-y-1">
                  <span className="text-slate-500 text-[10px] uppercase">Candidate</span>
                  <div className="text-white font-bold font-sans text-sm">{selectedItem.studentName}</div>
                </div>

                <div className="p-3 bg-glass-card rounded-xl border border-glass space-y-1">
                  <span className="text-slate-500 text-[10px] uppercase">Certificate Identifier</span>
                  <div className="text-cyan-300 font-bold">{selectedItem.certificateId}</div>
                </div>

                <div className="p-3 bg-glass-card rounded-xl border border-glass space-y-1">
                  <span className="text-slate-500 text-[10px] uppercase">Ethereum Tx Hash</span>
                  <div className="text-slate-300 text-[11px] break-all">{selectedItem.txHash}</div>
                </div>

                <div className="p-3 bg-glass-card rounded-xl border border-glass space-y-1">
                  <span className="text-slate-500 text-[10px] uppercase">Canonical SHA-256 Digest</span>
                  <div className="text-slate-300 text-[11px] break-all">{selectedItem.canonicalHash}</div>
                </div>
              </div>

              <div className="flex items-center justify-end space-x-3 pt-2">
                <button
                  onClick={() => setSelectedItem(null)}
                  className="px-4 py-2 bg-glass hover:bg-white/10 text-slate-300 rounded-xl text-xs font-mono-custom"
                >
                  Close
                </button>
                <Link
                  to={`/detail/${selectedItem.certificateId}`}
                  className="px-4 py-2 bg-emerald-500 text-black font-bold rounded-xl text-xs font-heading flex items-center space-x-1.5 shadow-lg glow-emerald"
                >
                  <span>Open 3D Viewer</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>
    </VerifierLayout>
  );
};
