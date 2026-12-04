import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { loginUser } from '../utils/apiClient';
import { showToast } from '../utils/uiFeedback';

const asset = (p: string) => `${import.meta.env.BASE_URL}${p}`;

export default function Login() {
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [shaking, setShaking] = useState(false);

  function triggerShake() {
    setShaking(false);
    requestAnimationFrame(() => setShaking(true));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim()) {
      triggerShake();
      showToast('Username wajib diisi', 'error');
      return;
    }
    if (!password) {
      triggerShake();
      showToast('Password wajib diisi', 'error');
      return;
    }

    setLoading(true);
    try {
      const user = await loginUser(username.trim(), password);
      sessionStorage.setItem('verita-just-logged-in', '1');
      showToast('Selamat datang, ' + user.nama_lengkap, 'success');
      navigate('/welcome', { replace: true });
    } catch (err) {
      setLoading(false);
      triggerShake();
      const msg = err instanceof Error ? err.message : 'Gagal masuk ke server';
      showToast(msg, 'error');
    }
  }

  return (
    <div
      onAnimationEnd={() => setShaking(false)}
      className={`lm-form-box ${shaking ? 'is-shaking' : ''}`}
    >
      <div className="lm-form-brand">
        <img src={asset('verita-icon.svg')} alt="Verita" className="w-9 h-9" />
        <div className="flex flex-col leading-tight">
          <span className="font-bold text-base">Verita</span>
          <span className="text-[11px] opacity-60">Evidence &amp; Document Builder</span>
        </div>
      </div>

      <div className="mb-5">
        <h2 className="text-xl font-bold tracking-tight">Masuk ke Workspace</h2>
        <p className="text-xs opacity-65 mt-1">
          Autentikasi akun tim untuk melanjutkan.
        </p>
      </div>

      <form onSubmit={handleSubmit}>
        <div className="lm-field">
          <input
            id="lm-username"
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder=" "
            autoComplete="username"
            disabled={loading}
            className="lm-input"
          />
          <label htmlFor="lm-username" className="lm-label">
            Username
          </label>
        </div>

        <div className="lm-field">
          <input
            id="lm-password"
            type={showPass ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder=" "
            autoComplete="current-password"
            disabled={loading}
            className="lm-input"
          />
          <label htmlFor="lm-password" className="lm-label">
            Password
          </label>
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShowPass((v) => !v)}
            aria-label={showPass ? 'Sembunyikan password' : 'Lihat password'}
            title={showPass ? 'Sembunyikan password' : 'Lihat password'}
            className="lm-eye-btn"
          >
            {showPass ? (
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                <line x1="1" y1="1" x2="23" y2="23" />
              </svg>
            ) : (
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            )}
          </button>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="lm-submit-btn"
        >
          {loading ? 'Memverifikasi...' : 'Masuk →'}
        </button>
      </form>
    </div>
  );
}
