import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { formatClock, mediaUri, copyText } from '../utils';
import { QUICK_SEARCHES, matchCuratedSuggestions } from '../tastes';
import { IconSearch, IconClose, IconCopy, IconYoutube, IconSoundCloud, IconMusic, IconSpark, IconPlay, IconPlus, IconLink } from '../icons';

const SEARCH_SOURCES = [
  { id: 'youtube', label: 'YouTube', Icon: IconYoutube },
  { id: 'soundcloud', label: 'SoundCloud', Icon: IconSoundCloud }
];

function YoutubeCover({ item }) {
  const [broken, setBroken] = useState(false);
  if (!item.thumbnail || broken) {
    return (
      <div className="cover cover--placeholder" aria-hidden="true">
        <IconMusic size={24} />
      </div>
    );
  }
  return (
    <div className="cover">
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

export default function SearchPage({ notify, onPlayNow, onAddToQueue, onPlayUrl, searchRequest, onSearched, onOpenDetail }) {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestBox, setSuggestBox] = useState(null);
  const [urlInput, setUrlInput] = useState('');
  const [urlBusy, setUrlBusy] = useState(false);
  const [urlError, setUrlError] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [items, setItems] = useState([]);
  const [source, setSource] = useState('youtube');
  const [searchedSource, setSearchedSource] = useState('youtube');
  const [searchedQuery, setSearchedQuery] = useState('');
  const [cache, setCache] = useState('');
  const [elapsedMs, setElapsedMs] = useState(null);
  const [nextCursor, setNextCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busyId, setBusyId] = useState('');
  const searchAbortRef = useRef(null);
  const suggestAbortRef = useRef(null);
  const suggestTimerRef = useRef(null);
  const inputRef = useRef(null);
  const loadingMoreRef = useRef(false);
  const loadMoreRef = useRef(null);
  const sentinelRef = useRef(null);

  const updateSuggestBox = useCallback(() => {
    const input = inputRef.current;
    if (!input) return;
    const rect = input.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 16;
    setSuggestBox({
      left: rect.left,
      top: rect.bottom + 7,
      width: rect.width,
      maxHeight: Math.max(160, Math.min(320, spaceBelow))
    });
  }, []);

  useEffect(() => {
    if (!showSuggestions || suggestions.length === 0) return undefined;
    updateSuggestBox();
    const onViewportChange = () => updateSuggestBox();
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [showSuggestions, suggestions.length, updateSuggestBox]);

  useEffect(() => () => {
    searchAbortRef.current?.abort();
    suggestAbortRef.current?.abort();
    clearTimeout(suggestTimerRef.current);
  }, []);

  async function runSearch(raw, sourceOverride = source) {
    const term = raw.trim();
    if (term.length < 2) {
      setError('Nhập ít nhất 2 ký tự để tìm kiếm.');
      return;
    }
    const activeSource = sourceOverride === 'soundcloud' ? 'soundcloud' : 'youtube';
    setSource(activeSource);
    searchAbortRef.current?.abort();
    suggestAbortRef.current?.abort();
    clearTimeout(suggestTimerRef.current);
    setShowSuggestions(false);
    loadingMoreRef.current = false;
    setLoadingMore(false);
    setNextCursor(null);
    setHasMore(false);
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ q: term, limit: '20' });
      if (activeSource === 'soundcloud') params.set('source', 'soundcloud');
      const data = await api(`/search?${params.toString()}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setItems(Array.isArray(data?.items) ? data.items : []);
      const next = typeof data?.nextCursor === 'string' && data.nextCursor ? data.nextCursor : null;
      setNextCursor(next);
      setHasMore(Boolean(data?.hasMore && next));
      setCache(data?.cache || '');
      setElapsedMs(data?.elapsedMs ?? null);
      setSearchedQuery(term);
      setSearchedSource(activeSource);
      onSearched?.(term, activeSource);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setItems([]);
      setNextCursor(null);
      setHasMore(false);
      setSearchedQuery(term);
      setSearchedSource(activeSource);
      setError(err?.message || 'Không thể tìm kiếm lúc này.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  async function loadMore() {
    if (loading || loadingMoreRef.current || !hasMore || !nextCursor) return;
    const cursor = nextCursor;
    const term = searchedQuery;
    if (!term) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    try {
      const params = new URLSearchParams({ q: term, limit: '20', cursor });
      if (searchedSource === 'soundcloud') params.set('source', 'soundcloud');
      const data = await api(`/search?${params.toString()}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const incoming = Array.isArray(data?.items) ? data.items : [];
      setItems(prev => {
        const seen = new Set(prev.map(item => item?.id).filter(Boolean));
        const merged = [...prev];
        for (const item of incoming) {
          if (item?.id) {
            if (seen.has(item.id)) continue;
            seen.add(item.id);
          }
          merged.push(item);
        }
        return merged;
      });
      const next = typeof data?.nextCursor === 'string' && data.nextCursor ? data.nextCursor : null;
      setNextCursor(next);
      setHasMore(Boolean(data?.hasMore && next));
      setCache(data?.cache || '');
      setElapsedMs(data?.elapsedMs ?? null);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      notify(err?.message || 'Không tải thêm được kết quả.', 'error');
    } finally {
      loadingMoreRef.current = false;
      if (!controller.signal.aborted) setLoadingMore(false);
    }
  }

  loadMoreRef.current = loadMore;

  useEffect(() => {
    if (!hasMore || loading || !nextCursor || items.length === 0) return undefined;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) loadMoreRef.current?.();
    }, { rootMargin: '320px 0px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loading, nextCursor, items.length]);

  useEffect(() => {
    if (searchRequest?.term) {
      const requestedSource = searchRequest.source === 'soundcloud' ? 'soundcloud' : 'youtube';
      setQuery(searchRequest.term);
      setSource(requestedSource);
      runSearch(searchRequest.term, requestedSource);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchRequest?.id]);

  function switchSource(nextSource) {
    if (nextSource === source) return;
    setSource(nextSource);
    setError('');
    const term = query.trim().length >= 2 ? query.trim() : searchedQuery;
    if (term && term.length >= 2) {
      runSearch(term, nextSource);
    } else {
      setItems([]);
      setSearchedQuery('');
      setSearchedSource(nextSource);
      setNextCursor(null);
      setHasMore(false);
    }
  }

  function handleInputChange(value) {
    setQuery(value);
    setError('');
    clearTimeout(suggestTimerRef.current);
    suggestAbortRef.current?.abort();
    const term = value.trim();
    if (term.length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }
    suggestTimerRef.current = setTimeout(async () => {
      const local = matchCuratedSuggestions(term, 5);
      if (local.length > 0) {
        setSuggestions(local);
        setShowSuggestions(true);
      }
      const controller = new AbortController();
      suggestAbortRef.current = controller;
      try {
        const params = new URLSearchParams({ q: term, limit: '8' });
        const data = await api(`/suggest?${params.toString()}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        const upstream = Array.isArray(data?.items) ? data.items : [];
        const merged = [...new Set([...local, ...upstream])].slice(0, 8);
        setSuggestions(merged);
        setShowSuggestions(merged.length > 0);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setSuggestions(local);
          setShowSuggestions(local.length > 0);
        }
      }
    }, 300);
  }

  async function playFromUrl(raw) {
    const value = String(raw ?? '').trim();
    if (!value) {
      setUrlError('Dán link YouTube hoặc SoundCloud để phát.');
      return;
    }
    if (!onPlayUrl) {
      setUrlError('Tính năng phát từ URL chưa sẵn sàng.');
      return;
    }
    setUrlBusy(true);
    setUrlError('');
    try {
      await onPlayUrl(value);
      setUrlInput('');
    } catch (err) {
      setUrlError(err?.message || 'Không thể phát nhạc từ link này.');
    } finally {
      setUrlBusy(false);
    }
  }

  function handleUrlSubmit(event) {
    event.preventDefault();
    playFromUrl(urlInput);
  }

  function handleSubmit(event) {
    event.preventDefault();
    const term = query.trim();
    if (onPlayUrl && /^https?:\/\//i.test(term)) {
      playFromUrl(term);
      return;
    }
    runSearch(query, source);
  }

  function chooseSuggestion(value) {
    setQuery(value);
    setShowSuggestions(false);
    runSearch(value, source);
  }

  function clearSearch() {
    searchAbortRef.current?.abort();
    loadingMoreRef.current = false;
    setQuery('');
    setItems([]);
    setSearchedQuery('');
    setSearchedSource(source);
    setError('');
    setCache('');
    setElapsedMs(null);
    setNextCursor(null);
    setHasMore(false);
    setLoadingMore(false);
    setShowSuggestions(false);
    setSuggestions([]);
    inputRef.current?.focus();
  }

  async function copyLink(url) {
    const copied = await copyText(url);
    if (copied) notify('Đã sao chép link YouTube.', 'success');
    else notify('Không thể sao chép link.', 'error');
  }

  async function handleAction(item, action) {
    if (busyId) return;
    setBusyId(item.id);
    try {
      const uri = mediaUri(item);
      if (action === 'play') await onPlayNow(uri, item);
      else await onAddToQueue(uri);
    } catch (err) {
      notify(err?.message || 'Thao tác phát nhạc thất bại.', 'error');
    } finally {
      setBusyId('');
    }
  }

  const hasSearched = Boolean(searchedQuery);

  return (
    <div className="view-stack">
      <section className="page-hero">
        <div className="eyebrow">
          {source === 'soundcloud' ? <IconSoundCloud size={16} /> : <IconYoutube size={16} />}
          {source === 'soundcloud' ? 'SoundCloud' : 'Tìm kiếm YouTube'}
        </div>
        <h1>{source === 'soundcloud' ? 'Tìm nhạc trên SoundCloud' : 'Tìm nhạc trên YouTube'}</h1>
        <p className="page-subtitle">
          {source === 'soundcloud'
            ? 'Tìm bài hát, bản remix và playlist trên SoundCloud rồi phát ngay qua loa gắn với server.'
            : 'Tìm bài hát, video và playlist theo kết quả tìm kiếm của YouTube rồi phát ngay trên loa gắn với server.'}
        </p>
        <div className="source-tabs" role="tablist" aria-label="Nguồn tìm kiếm">
          {SEARCH_SOURCES.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={source === id}
              className={`source-tab ${source === id ? 'is-active' : ''}`}
              onClick={() => switchSource(id)}
            >
              <Icon size={16} /> {label}
            </button>
          ))}
        </div>
        <form className="search-form" onSubmit={handleSubmit} role="search">
          <div className="search-field">
            <IconSearch size={20} className="search-field-icon" />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={event => handleInputChange(event.target.value)}
              onFocus={() => suggestions.length > 0 && setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 120)}
              placeholder={source === 'soundcloud'
                ? 'Tìm trên SoundCloud… (lofi chill, remix, The Weeknd…)'
                : 'Nhập tên bài hát, nghệ sĩ, video… (lofi, Tây Nguyên Sound, The Weeknd…)'}
              aria-label={source === 'soundcloud' ? 'Tìm nhạc trên SoundCloud' : 'Tìm nhạc trên YouTube'}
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
            {loading ? 'Đang tìm…' : 'Tìm kiếm'}
          </button>
        </form>
        {showSuggestions && suggestions.length > 0 && suggestBox && typeof document !== 'undefined' && createPortal(
          <ul
            className="suggestions suggestions--floating"
            role="listbox"
            aria-label="Gợi ý tìm kiếm"
            style={{ left: suggestBox.left, top: suggestBox.top, width: suggestBox.width, maxHeight: suggestBox.maxHeight }}
          >
            {suggestions.map(suggestion => (
              <li key={suggestion}>
                <button
                  type="button"
                  role="option"
                  aria-selected="false"
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => chooseSuggestion(suggestion)}
                >
                  <IconSearch size={15} />
                  <span>{suggestion}</span>
                </button>
              </li>
            ))}
          </ul>,
          document.body
        )}
        <div className="quick-searches">
          <span className="quick-label"><IconSpark size={14} /> Gu nhạc của bạn</span>
          {QUICK_SEARCHES.map(item => (
            <button
              key={item.query}
              type="button"
              className="chip"
              onClick={() => { setQuery(item.query); runSearch(item.query, source); }}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      <section className="play-url-panel" aria-label="Phát nhạc từ URL">
        <div className="play-url-head">
          <div>
            <div className="eyebrow"><IconLink size={15} /> Phát nhạc từ URL</div>
            <h2>Dán link YouTube hoặc SoundCloud để phát ngay</h2>
            <p>Hỗ trợ video/playlist YouTube (youtube.com, youtu.be, music.youtube.com) và link bài hát SoundCloud.</p>
          </div>
        </div>
        <form className="play-url-form" onSubmit={handleUrlSubmit} role="search">
          <div className="play-url-field">
            <IconLink size={18} className="play-url-icon" />
            <input
              type="text"
              inputMode="url"
              value={urlInput}
              onChange={event => { setUrlInput(event.target.value); setUrlError(''); }}
              placeholder="https://www.youtube.com/watch?v=… hoặc https://soundcloud.com/…"
              aria-label="Nhập link nhạc cần phát"
              autoComplete="off"
              spellCheck="false"
            />
            {urlInput && (
              <button
                type="button"
                className="icon-button clear-input"
                onClick={() => { setUrlInput(''); setUrlError(''); }}
                aria-label="Xoá link"
              >
                <IconClose size={17} />
              </button>
            )}
          </div>
          <button type="submit" className="btn btn-primary btn-lg" disabled={urlBusy || !urlInput.trim()}>
            {urlBusy ? <span className="spinner spinner--dark" /> : <IconPlay size={18} />}
            {urlBusy ? 'Đang phát…' : 'Phát từ URL'}
          </button>
        </form>
        {urlError && <p className="play-url-error" role="alert">{urlError}</p>}
      </section>

      {error && <div className="callout callout--error" role="alert">{error}</div>}

      {loading && (
        <div className="result-list" aria-busy="true" aria-label="Đang tải kết quả">
          {Array.from({ length: 5 }).map((_, index) => (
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
            <h2>Kết quả {searchedSource === 'soundcloud' ? 'trên SoundCloud ' : ''}cho “{searchedQuery}”</h2>
            <p>{items.length} bài hát / video{hasMore ? ' · cuộn xuống để tải thêm' : ''}</p>
          </div>
          <div className="result-badges">
            {cache && <span className={`badge ${cache === 'HIT' ? 'badge--success' : 'badge--muted'}`}>Cache {cache}</span>}
            {Number.isFinite(elapsedMs) && <span className="badge badge--muted">{Math.round(elapsedMs)} ms</span>}
          </div>
        </div>
      )}

      {!loading && hasSearched && items.length > 0 && (
        <div className="result-list">
          {items.map((item, index) => (
            <article
              className="result-row result-row--clickable"
              key={item.id || `${item.url}-${index}`}
              onClick={event => { if (!event.target.closest('button, a')) onOpenDetail?.(item); }}
              onKeyDown={event => {
                if (event.target !== event.currentTarget) return;
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onOpenDetail?.(item);
                }
              }}
              tabIndex={0}
              aria-label={`${item.title} — mở trang chi tiết`}
            >
              <YoutubeCover item={item} />
              <div className="result-info">
                <h3 title={item.title}>{item.title}</h3>
                <p className="result-artists">{item.artists?.length ? item.artists.join(', ') : 'Không rõ nghệ sĩ'}</p>
                <div className="result-meta">
                  {item.album && <span className="meta-chip" title={item.album}>{item.album}</span>}
                  {item.isLive ? (
                    <span className="meta-duration meta-duration--live">🔴 Livestream</span>
                  ) : Number.isFinite(item.durationSeconds) ? (
                    <span className="meta-duration">{formatClock(item.durationSeconds)}</span>
                  ) : null}
                  <span className={`source-pill source-pill--${item.source === 'soundcloud' ? 'soundcloud' : 'youtube'}`}>
                    {item.source === 'soundcloud' ? 'SoundCloud' : 'YouTube'}
                  </span>
                </div>
              </div>
              <div className="result-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={Boolean(busyId)}
                  onClick={() => handleAction(item, 'play')}
                >
                  {busyId === item.id ? <span className="spinner spinner--dark" /> : <IconPlay size={16} />}
                  Phát ngay
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={Boolean(busyId)}
                  onClick={() => handleAction(item, 'add')}
                >
                  <IconPlus size={16} /> Thêm vào hàng đợi
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon-only"
                  onClick={() => copyLink(item.url)}
                  title="Sao chép link"
                  aria-label={`Sao chép link ${item.title}`}
                >
                  <IconCopy size={17} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {!loading && hasSearched && items.length > 0 && (
        <div className="search-more">
          {hasMore && nextCursor ? (
            <button
              type="button"
              className="btn btn-secondary search-more-btn"
              onClick={loadMore}
              disabled={loadingMore}
            >
              {loadingMore ? <span className="spinner" /> : <IconPlus size={16} />}
              {loadingMore ? 'Đang tải thêm…' : 'Tải thêm kết quả'}
            </button>
          ) : (
            <span className="search-end-note">Đã hiển thị hết kết quả cho “{searchedQuery}”.</span>
          )}
          {hasMore && <div ref={sentinelRef} className="search-more-sentinel" aria-hidden="true" />}
        </div>
      )}

      {!loading && !error && !hasSearched && (
        <section className="empty-state">
          <div className="empty-art"><IconMusic size={34} /></div>
          <h2>Bắt đầu tìm nhạc</h2>
          <p>Nhập tên bài hát hoặc nghệ sĩ ở ô tìm kiếm phía trên. Kết quả {source === 'soundcloud' ? 'SoundCloud' : 'YouTube Music'} sẽ hiển thị dạng danh sách gọn, dễ chọn.</p>
        </section>
      )}

      {!loading && hasSearched && items.length === 0 && !error && (
        <section className="empty-state">
          <div className="empty-art"><IconSearch size={30} /></div>
          <h2>Không tìm thấy kết quả</h2>
          <p>Thử từ khoá khác, ngắn hơn hoặc kiểm tra lại chính tả{searchedSource === 'soundcloud' ? ' (SoundCloud)' : ''}.</p>
        </section>
      )}
    </div>
  );
}
