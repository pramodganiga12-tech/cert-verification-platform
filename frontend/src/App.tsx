import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { GatewayLandingPage } from './pages/GatewayLandingPage';
import { LoginPage } from './pages/LoginPage';
import { DashboardOverviewPage } from './pages/DashboardOverviewPage';
import { CertificateRegistryPage } from './pages/CertificateRegistryPage';
import { StudentRegistryPage } from './pages/StudentRegistryPage';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { StudentWalletPage } from './pages/StudentWalletPage';
import { PublicVerificationPage } from './pages/PublicVerificationPage';
import { InstitutionVerificationPage } from './pages/InstitutionVerificationPage';
import { CertificateDetailPage } from './pages/CertificateDetailPage';
import { HowItWorksPage } from './pages/HowItWorksPage';
import { VerifierLoginPage } from './pages/VerifierLoginPage';
import { VerifierDashboardPage } from './pages/VerifierDashboardPage';
import { VerifierQRScannerPage } from './pages/VerifierQRScannerPage';
import { VerifierSearchPage } from './pages/VerifierSearchPage';
import { VerifierHistoryPage } from './pages/VerifierHistoryPage';
import { PageTransition } from './components/animation/PageTransition';

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated } = useAuth();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
};

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <PageTransition>
          <Routes>
            {/* Top-Level CertTrust EVM Architecture Gateway */}
            <Route path="/" element={<GatewayLandingPage />} />

            {/* Quick Public Standalone Verification Page */}
            <Route path="/verify" element={<PublicVerificationPage />} />

            {/* ========================================================= */}
            {/* 1. VERIFIER PORTAL ROUTES                                 */}
            {/* ========================================================= */}
            <Route path="/verifier" element={<Navigate to="/verifier/dashboard" replace />} />
            <Route path="/verifier/login" element={<VerifierLoginPage />} />
            <Route path="/verifier/dashboard" element={<VerifierDashboardPage />} />
            <Route path="/verifier/qr" element={<VerifierQRScannerPage />} />
            <Route path="/verifier/verify" element={<VerifierSearchPage />} />
            <Route path="/verifier/history" element={<VerifierHistoryPage />} />

            {/* ========================================================= */}
            {/* 2. INSTITUTION PORTAL ROUTES                              */}
            {/* ========================================================= */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/institution/login" element={<LoginPage />} />
            <Route path="/institution" element={<Navigate to="/dashboard" replace />} />
            <Route path="/institution/dashboard" element={<Navigate to="/dashboard" replace />} />
            <Route path="/institution/certificates" element={<Navigate to="/dashboard/certificates" replace />} />
            <Route path="/institution/students" element={<Navigate to="/dashboard/students" replace />} />
            <Route path="/institution/audit" element={<Navigate to="/dashboard/audit" replace />} />

            {/* Protected Institution Admin Dashboard Routes */}
            <Route
              path="/dashboard"
              element={
                <ProtectedRoute>
                  <DashboardOverviewPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dashboard/certificates"
              element={
                <ProtectedRoute>
                  <CertificateRegistryPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dashboard/verify"
              element={
                <ProtectedRoute>
                  <InstitutionVerificationPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dashboard/students"
              element={
                <ProtectedRoute>
                  <StudentRegistryPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dashboard/audit"
              element={
                <ProtectedRoute>
                  <AuditLogsPage />
                </ProtectedRoute>
              }
            />

            {/* ========================================================= */}
            {/* 3. CREDENTIAL DETAILS & STUDENT WALLET                     */}
            {/* ========================================================= */}
            <Route path="/detail" element={<CertificateDetailPage />} />
            <Route path="/detail/:id" element={<CertificateDetailPage />} />
            <Route path="/how-it-works" element={<HowItWorksPage />} />
            <Route path="/wallet" element={<StudentWalletPage />} />

            {/* Fallback to Gateway */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </PageTransition>
      </BrowserRouter>
    </AuthProvider>
  );
}
