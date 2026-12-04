import React from 'react';
import { HashRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Welcome from './pages/Welcome';
import Lact from './pages/Lact';
import BuatBaut from './pages/BuatBaut';
import KompresFoto from './pages/KompresFoto';
import Login from './pages/Login';
import ToastContainer from './components/ToastContainer';
import { getStoredToken } from './utils/apiClient';

function RequireAuth({ children }: { children: React.ReactNode }) {
  const token = getStoredToken();
  if (!token) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <Router>
      <Routes>
        <Route
          path="/login"
          element={
            <>
              <Login />
              <ToastContainer />
            </>
          }
        />
        <Route
          path="/welcome"
          element={
            <RequireAuth>
              <Welcome />
            </RequireAuth>
          }
        />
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
    </Router>
  );
}
