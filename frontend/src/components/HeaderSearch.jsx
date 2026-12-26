import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { QUICK_SEARCHES, matchCuratedSuggestions } from '../tastes';
import { IconSearch, IconClose, IconSpark } from '../icons.jsx';

const quickSuggestions = () => QUICK_SEARCHES.map(item => ({
  label: item.label,
  value: item.query,
  type: 'quick'
}));

export default function HeaderSearch({ onSearch }) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const timerRef = useRef(null);
  const abortRef = useRef(null);
  const blurRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => () => {
    clearTimeout(timerRef.current);
    clearTimeout(blurRef.current);
    abortRef.current?.abort();
  }, []);

  function changeValue(value) {
    setQuery(value);
    setActiveIndex(-1);
    clearTimeout(timerRef.current);
    abortRef.current?.abort();
    const term = value.trim();
    if (!term) {
      setItems(quickSuggestions());
      setOpen(true);
      return;
    }
    if (term.length < 2) {
      setItems([]);
      setOpen(false);
      return;
    }
    const local = matchCuratedSuggestions(term, 5).map(s => ({ label: s, value: s, type: 'local' }));
    setItems(local);
    setOpen(local.length > 0);
    timerRef.current = setTimeout(async () => {
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const params = new URLSearchParams({ q: term, limit: '8' });
        const data = await api(`/suggest?${params.toString()}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        const upstream = Array.isArray(data?.items)
          ? data.items.map(s => ({ label: s, value: s, type: 'upstream' }))
          : [];
        const seen = new Set();
        const merged = [...local, ...upstream].filter(item => {
          const key = item.value.toLocaleLowerCase('vi');
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        }).slice(0, 8);
        setItems(merged);
        setOpen(merged.length > 0);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setItems(local);
          setOpen(local.length > 0);
        }
      }
    }, 280);
  }

  function submit(value) {
    const term = String(value ?? query).trim();
    if (term.length < 2) {
      setOpen(false);
      inputRef.current?.focus();
      return;
    }
    setQuery(term);
    setOpen(false);
    setActiveIndex(-1);
    onSearch(term);
  }

  function choose(item) {
    setQuery(item.value);
    setOpen(false);
    setActiveIndex(-1);
    onSearch(item.value);
  }

  function handleKeyDown(event) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) setOpen(true);
      setActiveIndex(index => Math.min(index + 1, Math.max(items.length - 1, 0)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex(index => Math.max(index - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (open && activeIndex >= 0 && items[activeIndex]) choose(items[activeIndex]);
      else submit();
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  }

  function handleFocus() {
    clearTimeout(blurRef.current);
    if (!query.trim()) {
      setItems(quickSuggestions());
      setOpen(true);
    } else if (items.length > 0) {
      setOpen(true);
    }
  }

  function handleBlur() {
    blurRef.current = setTimeout(() => setOpen(false), 140);
  }

  return (
    <div className="header-search" role="search">
      <div className="header-search-field">
        <IconSearch size={18} className="header-search-icon" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={event => changeValue(event.target.value)}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          placeholder="Tìm bài hát, nghệ sĩ… thử: Lofi, Tây Nguyên Sound, The Weeknd"
          aria-label="Tìm kiếm nhanh toàn ứng dụng"
          autoComplete="off"
          spellCheck="false"
        />
        {query && (
          <button
            type="button"
            className="icon-button header-search-clear"
            onMouseDown={event => event.preventDefault()}
            onClick={() => { changeValue(''); inputRef.current?.focus(); }}
            aria-label="Xoá tìm kiếm"
          >
            <IconClose size={16} />
          </button>
        )}
        {open && items.length > 0 && (
          <ul className="header-search-suggestions" role="listbox" aria-label="Đề xuất tìm kiếm">
            {!query.trim() && <li className="suggestion-heading">Gợi ý nhanh theo gu nhạc của bạn</li>}
            {items.map((item, index) => (
              <li key={`${item.type}-${item.value}`}>
                <button
                  type="button"
                  role="option"
                  aria-selected={activeIndex === index}
                  className={activeIndex === index ? 'is-active' : ''}
                  onMouseDown={event => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => choose(item)}
                >
                  {item.type === 'quick' ? <IconSpark size={15} /> : <IconSearch size={15} />}
                  <span>{item.label}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
