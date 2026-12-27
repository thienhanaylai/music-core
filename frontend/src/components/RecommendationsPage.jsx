import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { formatClock, youtubeVideoUri } from '../utils';
import YoutubeAuthModal from './YoutubeAuthModal.jsx';
import {
  IconPlay, IconPlus, IconMusic, IconSpark, IconRefresh, IconYoutube, IconHeadphones, IconCheck, IconGrid, IconShelf
} from '../icons.jsx';

const LAYOUT_STORAGE_KEY = 'pao-rec-layout-v1';
const NARROW_QUERY = '(max-width: 860px)';

function readLayoutPrefs() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(LAYOUT_STORAGE_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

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

function RecCard({ item, sectionId, busyKey, onAction, onOpenDetail }) {
  const busy = busyKey === `${sectionId}-${item.id}`;
  function handleOpen(event) {
    if (event.target.closest('button, a')) return;
    onOpenDetail?.(item);
  }
  function handleKeyDown(event) {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onOpenDetail?.(item);
    }
  }
  return (
    <article
      className="rec-card rec-card--clickable"
      onClick={handleOpen}
      onKeyDown={handleKeyDown}
      tabIndex={0}
      aria-label={`${item.title} — mở trang chi tiết`}
    >
      <div className="rec-card-media">
        <RecCover item={item} />
        {(item.isLive || Number.isFinite(item.durationSeconds) || item.isPlaylist) && (
          <span className={`rec-duration ${item.isLive ? 'rec-duration--live' : ''}`}>
            {item.isLive ? '🔴 Livestream' : (Number.isFinite(item.durationSeconds) ? formatClock(item.durationSeconds) : 'Tuyển tập')}
          </span>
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
      </div>
    </article>
  );
}

export default function RecommendationsPage({ notify, onPlayNow, onAddToQueue, onPlayPlaylist, onOpenDetail }) {
  const [sections, setSections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cache, setCache] = useState('');
  const [elapsedMs, setElapsedMs] = useState(null);
  const [loadingSection, setLoadingSection] = useState('');
  const [sectionErrors, setSectionErrors] = useState({});
  const [busyKey, setBusyKey] = useState('');
  const [auth, setAuth] = useState({ connected: false, pending: null, error: null });
  const [authBusy, setAuthBusy] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [layoutPrefs, setLayoutPrefs] = useState(readLayoutPrefs);
  const [isNarrow, setIsNarrow] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia(NARROW_QUERY).matches
  );

  useEffect(() => {
    const media = window.matchMedia(NARROW_QUERY);
    const onChange = event => setIsNarrow(event.matches);
    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }, []);

  const isGridLayout = sectionId => (layoutPrefs[sectionId] ?? (isNarrow ? 'row' : 'grid')) === 'grid';

  function toggleLayout(sectionId) {
    setLayoutPrefs(prev => {
      const current = prev[sectionId] ?? (isNarrow ? 'row' : 'grid');
      const next = { ...prev, [sectionId]: current === 'grid' ? 'row' : 'grid' };
      try {
        window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* storage may be unavailable */
      }
      return next;
    });
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setSectionErrors({});
    setLoadingSection('');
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

  async function handleLoadMoreSection(section) {
    const cursor = section?.nextCursor;
    if (!cursor || loadingSection || loading) return;
    const sectionId = section.id;
    setLoadingSection(sectionId);
    setSectionErrors(previous => ({ ...previous, [sectionId]: '' }));
    try {
      const params = new URLSearchParams({ cursor });
      const data = await api(`/recommendations/more?${params.toString()}`);
      const incoming = Array.isArray(data?.items) ? data.items : [];
      setSections(previous => previous.map(current => {
        if (current.id !== sectionId) return current;
        const existing = Array.isArray(current.items) ? current.items : [];
        const seen = new Set(existing.map(item => item?.id).filter(Boolean));
        const merged = [...existing];
        for (const item of incoming) {
          if (item?.id) {
            if (seen.has(item.id)) continue;
            seen.add(item.id);
          }
          merged.push(item);
        }
        return {
          ...current,
          items: merged,
          nextCursor: typeof data?.nextCursor === 'string' && data.nextCursor ? data.nextCursor : null
        };
      }));
    } catch (err) {
      setSectionErrors(previous => ({ ...previous, [sectionId]: err?.message || 'Không tải thêm được đề xuất.' }));
    } finally {
      setLoadingSection('');
    }
  }

  const loadAuth = useCallback(async () => {
    try {
      const status = await api('/youtube/auth');
      setAuth(status);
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
          notify('Đã kết nối Gmail! Đang tải đề xuất cá nhân.', 'success');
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
      if (action === 'play') {
        if (item.isPlaylist && item.playlistId && onPlayPlaylist) await onPlayPlaylist(item);
        else await onPlayNow(uri, item);
      } else {
        await onAddToQueue(uri);
      }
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
              <div className={`shelf-row ${isNarrow ? '' : 'rec-grid'}`}>
                {Array.from({ length: 10 }).map((_, i) => (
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

      {!loading && !error && sections.map(section => {
        const grid = isGridLayout(section.id);
        return (
          <section className="rec-section" key={section.id} id={`rec-${section.id}`}>
            <div className="rec-section-header">
              <div className="rec-section-title">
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
              <button
                type="button"
                className="rec-layout-toggle"
                onClick={() => toggleLayout(section.id)}
                aria-expanded={grid}
                aria-label={grid ? `Thu gọn ${section.title} thành một hàng` : `Mở rộng ${section.title} dạng lưới`}
                title={grid ? 'Thu gọn thành một hàng' : 'Mở rộng dạng lưới'}
              >
                {grid ? <IconShelf size={17} /> : <IconGrid size={17} />}
              </button>
            </div>
            <div className={`shelf-row ${grid ? 'rec-grid' : ''}`}>
              {section.items.map(item => (
                <RecCard
                  key={`${section.id}-${item.id}`}
                  item={item}
                  sectionId={section.id}
                  busyKey={busyKey}
                  onAction={handleAction}
                  onOpenDetail={onOpenDetail}
                />
              ))}
            </div>
            {(section.nextCursor || sectionErrors[section.id]) && (
              <div className="rec-section-more">
                {sectionErrors[section.id] && (
                  <span className="rec-more-error" role="alert">{sectionErrors[section.id]}</span>
                )}
                {section.nextCursor && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-small rec-more-btn"
                    onClick={() => handleLoadMoreSection(section)}
                    disabled={loadingSection === section.id || Boolean(loading)}
                  >
                    {loadingSection === section.id ? <span className="spinner" /> : <IconPlus size={15} />}
                    {loadingSection === section.id ? 'Đang tải thêm…' : 'Xem thêm'}
                  </button>
                )}
              </div>
            )}
          </section>
        );
      })}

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
