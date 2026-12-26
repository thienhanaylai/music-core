import { useState } from 'react';
import { api } from '../api';
import { IconLogo, IconEye, IconEyeOff, IconHeadphones } from '../icons';

export default function LoginScreen({ onLogin }) {
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    const value = token.trim();
    if (!value) {
      setError('Vui lòng nhập API token.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('/login', {
        method: 'POST',
        body: { token: value },
        handleUnauthorized: false
      });
      setToken('');
      onLogin();
    } catch (err) {
      setError(err?.status === 401 ? 'API token không đúng. Kiểm tra lại trong /opt/music-core/.env.' : (err?.message || 'Đăng nhập thất bại.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-glow login-glow--one" />
      <div className="login-glow login-glow--two" />
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-brand">
          <IconLogo size={64} className="login-logo" />
          <div>
            <h1 id="login-title">Music Core</h1>
            <p>Trung tâm tìm kiếm &amp; phát nhạc gia đình</p>
          </div>
        </div>
        <div className="login-note">
          <IconHeadphones size={18} />
          <span>Tìm metadata YouTube Music và phát thư viện local qua loa máy chủ.</span>
        </div>
        <form onSubmit={handleSubmit} className="login-form">
          <label htmlFor="api-token">API token</label>
          <div className="password-field">
            <input
              id="api-token"
              name="token"
              type={showToken ? 'text' : 'password'}
              autoComplete="current-password"
              autoFocus
              spellCheck="false"
              placeholder="Dán API token tại đây…"
              value={token}
              onChange={event => setToken(event.target.value)}
              aria-invalid={error ? 'true' : 'false'}
              aria-describedby={error ? 'login-error' : undefined}
            />
            <button
              type="button"
              className="icon-button password-toggle"
              onClick={() => setShowToken(value => !value)}
              aria-label={showToken ? 'Ẩn token' : 'Hiện token'}
              title={showToken ? 'Ẩn token' : 'Hiện token'}
            >
              {showToken ? <IconEyeOff size={18} /> : <IconEye size={18} />}
            </button>
          </div>
          {error && <div id="login-error" className="form-error" role="alert">{error}</div>}
          <button type="submit" className="btn btn-primary btn-lg login-submit" disabled={busy}>
            {busy ? 'Đang kiểm tra…' : 'Đăng nhập'}
          </button>
        </form>
        <p className="login-hint">
          Token được lưu trong <code>/opt/music-core/.env</code> (biến <code>API_TOKEN</code>).
          Phiên đăng nhập dùng cookie HttpOnly, không lưu token trong trình duyệt.
        </p>
      </section>
    </div>
  );
}
