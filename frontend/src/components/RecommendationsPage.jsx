import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { formatClock, youtubeVideoUri } from '../utils';
import YoutubeAuthModal from './YoutubeAuthModal.jsx';
import {
  IconPlay, IconPlus, IconExternal, IconMusic, IconSpark, IconRefresh, IconYoutube, IconHeadphones, IconCheck
} from '../icons.jsx';

function RecCover({ item }) {
  const [broken, setBroken] = useState(false);
  if (!item.thumbnail || broken) {
    return (
      <div className="rec-cover rec-cover--placeholder" aria-hidden="true">
        <IconMusic size={28} />
      </div>
    );
  }
  return (
    <div className="rec-cover">
      <img
        src={item.thumbnail}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
      />
    </div>
  );
}

function RecCard({ item, sectionId, busyKey, onAction }) {
  const busy = busyKey === `${sectionId}-${item.id}`;
  return (
    <article className="rec-card">
      <div className="rec-card-media">
        <RecCover item={item} />
        {Number.isFinite(item.durationSeconds) && (
          <span className="rec-duration">{formatClock(item.durationSeconds)}</span>
        )}
        <button
          type="button"
          className="rec-play-overlay"
          onClick={() => onAction(item, 'play', sectionId)}
          disabled={Boolean(busyKey)}
          aria-label={`Phát ngay ${item.title}`}
          title="Phát ngay trên loa server"
        >
          {busy ? <span className="spinner" /> : <IconPlay size={20} />}
        </button>
      </div>
      <h3 title={item.title}>{item.title}</h3>
      <p className="rec-artist" title={item.artists?.join(', ')}>
        {item.artists?.length ? item.artists.join(', ') : 'Không rõ nghệ sĩ'}
      </p>
      <div className="rec-card-actions">
        <button
          type="button"
          className="btn btn-primary btn-small rec-action-play"
          onClick={() => onAction(item, 'play', sectionId)}
          disabled={Boolean(busyKey)}
        >
          {busy ? <span className="spinner spinner--dark" /> : <IconPlay size={14} />}
          Phát ngay
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-icon-only rec-action-icon"
          onClick={() => onAction(item, 'add', sectionId)}
          disabled={Boolean(busyKey)}
          title="Thêm vào hàng đợi"
          aria-label={`Thêm ${item.title} vào hàng đợi`}
        >
          <IconPlus size={16} />
        </button>
        <a
          className="btn btn-ghost btn-icon-only rec-action-icon"
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          title="Mở YouTube"
          aria-label={`Mở ${item.title} trên YouTube`}
        >
          <IconExternal size={16} />
        </a>
      </div>
    </article>
  );
}

export default function RecommendationsPage({ notify, onPlayNow, onAddToQueue }) {
  const [sections, setSections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cache, setCache] = useState('');
  const [elapsedMs, setElapsedMs] = useState(null);
  const [busyKey, setBusyKey] = useState('');
  const [auth, setAuth] = useState({ connected: false, pending: null, error: null });
  const [authBusy, setAuthBusy] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api('/recommendations');
      setSections(Array.isArray(data?.sections) ? data.sections : []);
      setCache(data?.cache || '');
      setElapsedMs(data?.elapsedMs ?? null);
    } catch (err) {
      setError(err?.message || 'Không tải được đề xuất lúc này.');
      setSections([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAuth = useCallback(async () => {
    try {
      const status = await api('/youtube/auth');
      setAuth(status);
      if (status?.pending?.userCode) setAuthOpen(true);
    } catch {
      /* keep disconnected state */
    }
  }, []);

  useEffect(() => { load(); loadAuth(); }, [load, loadAuth]);

  useEffect(() => {
    if (!authOpen) return undefined;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const status = await api('/youtube/auth');
        if (cancelled) return;
        setAuth(status);
        if (status?.connected) {
          setAuthOpen(false);
          notify('Đã kết nối Gmail! Đề xuất cá nhân đã sẵn sàng.', 'success');
          load();
        } else if (status?.error && !status?.pending) {
          setAuthOpen(false);
          notify(status.error, 'error');
        }
      } catch {
        /* transient polling error */
      }
    }, 2000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [authOpen, load, notify]);

  async function handleConnect() {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      const status = await api('/youtube/auth/start', { method: 'POST' });
      setAuth(status);
      if (status?.connected) {
        notify('Gmail đã kết nối.', 'success');
        load();
      } else if (status?.pending?.userCode) {
        setAuthOpen(true);
      } else if (status?.error) {
        notify(status.error, 'error');
      }
    } catch (err) {
      notify(err?.message || 'Không thể bắt đầu đăng nhập Gmail.', 'error');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleDisconnect() {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      const status = await api('/youtube/auth/logout', { method: 'POST' });
      setAuth(status);
      setAuthOpen(false);
      notify('Đã ngắt kết nối Gmail. Đề xuất chuyển về xu hướng công khai.', 'info');
      load();
    } catch (err) {
      notify(err?.message || 'Không thể ngắt kết nối Gmail.', 'error');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleAction(item, action, sectionId) {
    if (busyKey) return;
    const key = `${sectionId}-${item.id}`;
    setBusyKey(key);
    try {
      const uri = youtubeVideoUri(item);
      if (action === 'play') await onPlayNow(uri);
      else await onAddToQueue(uri);
    } catch (err) {
      notify(err?.message || 'Thao tác phát nhạc thất bại.', 'error');
    } finally {
      setBusyKey('');
    }
  }

  const totalItems = sections.reduce((sum, s) => sum + (s.items?.length || 0), 0);

  return (
    <div className="view-stack">
      <section className="page-hero rec-hero">
        <div className="eyebrow"><IconSpark size={16} /> Đề xuất theo xu hướng · YouTube Music</div>
        <h1>Đề xuất cho bạn</h1>
        <p className="page-subtitle">
          {auth.connected
            ? 'Đang hiển thị đề xuất cá nhân hoá từ trang chủ YouTube Music của tài khoản Gmail đã kết nối, kèm các mục theo gu nhạc của bạn và xu hướng chung. Bấm phát để nghe ngay trên loa server.'
            : 'Đề xuất theo gu của bạn: Lofi, Tây Nguyên Sound, Bạn Có Tài Mà, The Weeknd, US-UK, TikTok — kèm nhạc thịnh hành, video mới và gợi ý YouTube Music. Kết nối Gmail để nhận đề xuất cá nhân hoá.'}
        </p>
        <div className="rec-auth-row">
          {auth?.connected ? (
            <>
              <span className="auth-pill auth-pill--on"><IconCheck size={14} /> Gmail đã kết nối</span>
              <button type="button" className="btn btn-ghost btn-small" onClick={handleDisconnect} disabled={authBusy}>
                Ngắt kết nối
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-secondary rec-auth-btn" onClick={handleConnect} disabled={authBusy}>
              <IconHeadphones size={16} />
              {authBusy ? 'Đang tạo mã đăng nhập…' : (auth?.pending?.userCode ? 'Tiếp tục đăng nhập Gmail' : 'Kết nối Gmail để cá nhân hoá')}
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={load} disabled={loading}>
            <IconRefresh size={16} /> {loading ? 'Đang tải…' : 'Tải lại đề xuất'}
          </button>
          <div className="result-badges">
            {totalItems > 0 && <span className="badge badge--muted">{totalItems} gợi ý</span>}
            {cache && <span className={`badge ${cache === 'HIT' ? 'badge--success' : 'badge--muted'}`}>Cache {cache}</span>}
            {Number.isFinite(elapsedMs) && <span className="badge badge--muted">{Math.round(elapsedMs)} ms</span>}
          </div>
        </div>
        {sections.some(section => section.source === 'interest') && (
          <div className="rec-taste-nav" aria-label="Mục đề xuất theo gu nhạc">
            {sections.filter(section => section.source === 'interest').map(section => (
              <button
                key={section.id}
                type="button"
                className="chip"
                onClick={() => document.getElementById(`rec-${section.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              >
                {section.title}
              </button>
            ))}
          </div>
        )}
      </section>

      {error && (
        <div className="callout callout--error" role="alert">
          {error}
          <button type="button" className="btn btn-ghost btn-small rec-retry" onClick={load}>Thử lại</button>
        </div>
      )}

      {loading && (
        <div className="rec-sections-loading" aria-busy="true">
          {Array.from({ length: 3 }).map((_, s) => (
            <div className="rec-section" key={s}>
              <div className="skeleton skeleton-line skeleton-line--short rec-skeleton-title" />
              <div className="shelf-row">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div className="rec-card rec-card--skeleton" key={i}>
                    <div className="rec-cover skeleton" />
                    <div className="skeleton skeleton-line skeleton-line--long" />
                    <div className="skeleton skeleton-line skeleton-line--short" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && !error && sections.length === 0 && (
        <section className="empty-state">
          <div className="empty-art"><IconYoutube size={30} /></div>
          <h2>Chưa có đề xuất</h2>
          <p>Thử tải lại, hoặc quay lại sau — dữ liệu xu hướng YouTube Music có thể tạm thời chưa sẵn sàng.</p>
        </section>
      )}

      {!loading && !error && sections.map(section => (
        <section className="rec-section" key={section.id} id={`rec-${section.id}`}>
          <div className="rec-section-header">
            <div>
              <h2>
                {section.source === 'personal' && <IconHeadphones size={17} />}
                {section.source === 'interest' && <IconMusic size={17} />}
                {section.source === 'explore' && <IconSpark size={17} />}
                {section.source === 'home' && <IconYoutube size={17} />}
                {section.title}
              </h2>
              <p>
                {section.source === 'personal'
                  ? 'Cá nhân hoá theo tài khoản Gmail đã kết nối'
                  : section.source === 'interest'
                    ? (section.description || 'Theo gu nhạc của bạn')
                    : (section.source === 'explore' ? 'Xu hướng & mới trên YouTube Music' : 'Gợi ý từ YouTube Music')}
                {' · '}{section.items.length} bài
              </p>
            </div>
          </div>
          <div className="shelf-row">
            {section.items.map(item => (
              <RecCard
                key={`${section.id}-${item.id}`}
                item={item}
                sectionId={section.id}
                busyKey={busyKey}
                onAction={handleAction}
              />
            ))}
          </div>
        </section>
      ))}

      {!loading && sections.length > 0 && (
        <div className="callout callout--info">
          <IconHeadphones size={18} />
          <span>
            {auth?.connected
              ? 'Đề xuất cá nhân hoá đang lấy từ trang chủ YouTube Music của tài khoản Gmail đã kết nối (token lưu trên server, không lộ ra trình duyệt).'
              : 'Đề xuất đang lấy công khai từ YouTube Music theo khu vực, không cần đăng nhập. Bấm “Kết nối Gmail” để nhận đề xuất cá nhân hoá như trên YouTube của bạn.'}
            {' '}Bấm <strong>Phát ngay</strong> để nghe qua loa server.
          </span>
        </div>
      )}

      {authOpen && auth?.pending?.userCode && (
        <YoutubeAuthModal
          pending={auth.pending}
          error={auth.error}
          onClose={() => setAuthOpen(false)}
        />
      )}
    </div>
  );
}
