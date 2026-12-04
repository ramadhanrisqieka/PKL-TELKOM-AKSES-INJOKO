import React, { Suspense, lazy } from 'react';
import { HashRouter as Router, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import Welcome from './pages/Welcome';
import Login from './pages/Login';
import MainLayout from './components/MainLayout';
import { getStoredToken } from './utils/apiClient';

const Lact = lazy(() => import('./pages/Lact'));
const BuatBaut = lazy(() => import('./pages/BuatBaut'));
const KompresFoto = lazy(() => import('./pages/KompresFoto'));

function RequireAuth({ children }: { children: React.ReactNode }) {
  const token = getStoredToken();
  if (!token) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

function UnifiedHomeShell({ isLoginMode }: { isLoginMode: boolean }) {
  return (
    <MainLayout pageTitle="Home" activeMenu="welcome" isLoginMode={isLoginMode}>
      <Outlet />
    </MainLayout>
  );
}

const PageLoader = () => (
  <div style={{ padding: '48px', textAlign: 'center', opacity: 0.6, fontWeight: 600 }}>
    Memuat workspace...
  </div>
);

export default function App() {
  return (
    <Router>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route element={<UnifiedHomeShell isLoginMode={false} />}>
            <Route
              path="/welcome"
              element={
                <RequireAuth>
                  <Welcome bare />
                </RequireAuth>
              }
            />
          </Route>
          <Route element={<UnifiedHomeShell isLoginMode={true} />}>
            <Route path="/login" element={<Login />} />
          </Route>
          <Route
            path="/lact"
            element={
              <RequireAuth>
                <Lact />
              </RequireAuth>
            }
          />
          <Route
            path="/baut"
            element={
              <RequireAuth>
                <BuatBaut />
              </RequireAuth>
            }
          />
          <Route
            path="/kompres-foto"
            element={
              <RequireAuth>
                <KompresFoto />
              </RequireAuth>
            }
          />
          <Route path="*" element={<Navigate to="/welcome" replace />} />
        </Routes>
      </Suspense>
    </Router>
  );
}
