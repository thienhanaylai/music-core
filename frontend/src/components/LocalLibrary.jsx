import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { formatMs, trackArtists } from '../utils';
import { IconSearch, IconClose, IconPlay, IconPlus, IconMusic, IconDisc } from '../icons';

export default function LocalLibrary({ notify, onPlayNow, onAddToQueue, onOpenDetail }) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [items, setItems] = useState([]);
  const [searchedQuery, setSearchedQuery] = useState('');
  const [busyUri, setBusyUri] = useState('');
  const abortRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function runSearch(raw) {
    const term = raw.trim();
    if (term.length < 2) {
      setError('Nhập ít nhất 2 ký tự để tìm trong thư viện local.');
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ q: term, limit: '25' });
      const data = await api(`/library/search?${params.toString()}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setItems(Array.isArray(data?.items) ? data.items : []);
      setSearchedQuery(term);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setItems([]);
      setSearchedQuery(term);
      setError(err?.message || 'Không thể tìm trong thư viện local.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    runSearch(query);
  }

  function clearSearch() {
    abortRef.current?.abort();
    setQuery('');
    setItems([]);
    setSearchedQuery('');
    setError('');
    inputRef.current?.focus();
  }

  async function handleAction(item, action) {
    if (busyUri) return;
    setBusyUri(item.uri);
    try {
      if (action === 'play') await onPlayNow(item.uri, item);
      else await onAddToQueue(item.uri);
    } catch (err) {
      notify(err?.message || 'Thao tác thất bại.', 'error');
    } finally {
      setBusyUri('');
    }
  }

  const hasSearched = Boolean(searchedQuery);

  return (
    <div className="view-stack">
      <section className="page-hero">
        <div className="eyebrow"><IconDisc size={16} /> Thư viện local · phát qua loa server</div>
        <h1>Thư viện nhạc local</h1>
        <p className="page-subtitle">
          Tìm và phát những file nhạc được phép sử dụng đã scan vào Mopidy. Âm thanh phát trực tiếp
          ra loa gắn với máy chủ.
        </p>
        <form className="search-form" onSubmit={handleSubmit} role="search">
          <div className="search-field">
            <IconSearch size={20} className="search-field-icon" />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={event => { setQuery(event.target.value); setError(''); }}
              placeholder="Tìm tên file, bài hát, nghệ sĩ trong thư viện local…"
              aria-label="Tìm trong thư viện local"
              autoComplete="off"
              spellCheck="false"
            />
            {query && (
              <button type="button" className="icon-button clear-input" onClick={clearSearch} aria-label="Xoá tìm kiếm">
                <IconClose size={17} />
              </button>
            )}
          </div>
          <button type="submit" className="btn btn-primary btn-lg" disabled={loading}>
            {loading ? <span className="spinner spinner--dark" /> : <IconSearch size={18} />}
            {loading ? 'Đang tìm…' : 'Tìm trong thư viện'}
          </button>
        </form>
      </section>

      {error && <div className="callout callout--error" role="alert">{error}</div>}

      {loading && (
        <div className="result-list" aria-busy="true">
          {Array.from({ length: 3 }).map((_, index) => (
            <div className="result-row skeleton-row" key={index}>
              <div className="cover skeleton" />
              <div className="result-info">
                <div className="skeleton skeleton-line skeleton-line--long" />
                <div className="skeleton skeleton-line skeleton-line--short" />
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && hasSearched && !error && (
        <div className="result-header">
          <div>
            <h2>Kết quả local cho “{searchedQuery}”</h2>
            <p>{items.length} bài trong thư viện đã scan</p>
          </div>
        </div>
      )}

      {!loading && hasSearched && !error && items.length > 0 && (
        <div className="result-list">
          {items.map(item => (
            <article
              className="result-row local-row result-row--clickable"
              key={item.uri}
              onClick={event => { if (!event.target.closest('button, a')) onOpenDetail?.(item); }}
              onKeyDown={event => {
                if (event.target !== event.currentTarget) return;
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onOpenDetail?.(item);
                }
              }}
              tabIndex={0}
              aria-label={`${item.name} — mở trang chi tiết`}
            >
              <div className="cover cover--placeholder cover--local" aria-hidden="true">
                <IconMusic size={24} />
              </div>
              <div className="result-info">
                <h3 title={item.name}>{item.name}</h3>
                <p className="result-artists">{trackArtists(item)}</p>
                <div className="result-meta">
                  {item.album?.name && <span className="meta-chip" title={item.album.name}>{item.album.name}</span>}
                  <span className="meta-duration">{formatMs(item.length)}</span>
                  <span className="source-pill source-pill--local">Local</span>
                </div>
              </div>
              <div className="result-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={Boolean(busyUri)}
                  onClick={() => handleAction(item, 'play')}
                >
                  {busyUri === item.uri ? <span className="spinner spinner--dark" /> : <IconPlay size={16} />}
                  Phát ngay
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={Boolean(busyUri)}
                  onClick={() => handleAction(item, 'add')}
                >
                  <IconPlus size={16} /> Thêm vào hàng đợi
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {!loading && !error && !hasSearched && (
        <section className="empty-state">
          <div className="empty-art"><IconDisc size={34} /></div>
          <h2>Chưa có kết quả</h2>
          <p>Nhập từ khoá để tìm trong thư viện local. Nếu thư viện đang trống, hãy chép nhạc vào
            <code> /opt/music-core/music</code> rồi scan lại.
          </p>
          <div className="code-hint">
            <code>docker compose exec mopidy mopidy --config /etc/mopidy/mopidy.conf local scan</code>
          </div>
        </section>
      )}

      {!loading && hasSearched && !error && items.length === 0 && (
        <section className="empty-state">
          <div className="empty-art"><IconSearch size={30} /></div>
          <h2>Không tìm thấy bài local nào</h2>
          <p>Thử từ khoá khác hoặc kiểm tra lại xem file đã được scan vào thư viện chưa.</p>
          <div className="code-hint">
            <code>docker compose exec mopidy mopidy --config /etc/mopidy/mopidy.conf local scan</code>
          </div>
        </section>
      )}

      <div className="callout callout--info">
        <IconMusic size={18} />
        <span>
          Muốn thêm nhạc local? Chép file vào thư mục <code>/opt/music-core/music</code> trên server rồi chạy
          lệnh scan ở trên. Mopidy-Local sẽ lập chỉ mục và các bài hát sẽ xuất hiện tại đây.
        </span>
      </div>
    </div>
  );
}
