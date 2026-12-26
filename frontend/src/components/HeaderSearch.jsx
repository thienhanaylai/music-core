import { Fragment, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { QUICK_SEARCHES, matchCuratedSuggestions } from '../tastes';
import { IconSearch, IconClose, IconSpark, IconHistory } from '../icons.jsx';

const quickSuggestions = () => QUICK_SEARCHES.map(item => ({
  label: item.label,
  value: item.query,
  type: 'quick'
}));

function recentQueries(searchHistory = []) {
  const seen = new Set();
  const list = [];
  for (const entry of Array.isArray(searchHistory) ? searchHistory : []) {
    const query = typeof entry === 'string' ? entry : entry?.query;
    const clean = String(query ?? '').trim();
    if (clean.length < 2) continue;
    const key = clean.toLocaleLowerCase('vi');
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(clean);
    if (list.length >= 6) break;
  }
  return list;
}

export default function HeaderSearch({ onSearch, searchHistory = [] }) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const timerRef = useRef(null);
  const abortRef = useRef(null);
  const blurRef = useRef(null);
  const inputRef = useRef(null);

  const historyItems = () => recentQueries(searchHistory).map(query => ({
    label: query,
    value: query,
    type: 'history'
  }));

  useEffect(() => {
    if (!open || query.trim()) return;
    setItems([...historyItems(), ...quickSuggestions()]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchHistory, open, query]);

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
      setItems([...historyItems(), ...quickSuggestions()]);
      setOpen(true);
      return;
    }
    if (term.length < 2) {
      setItems([]);
      setOpen(false);
      return;
    }
    const normalized = term.toLocaleLowerCase('vi');
    const matchedHistory = recentQueries(searchHistory)
      .filter(item => item.toLocaleLowerCase('vi').includes(normalized))
      .map(s => ({ label: s, value: s, type: 'history' }));
    const local = matchCuratedSuggestions(term, 5)
      .filter(s => !matchedHistory.some(item => item.value.toLocaleLowerCase('vi') === s.toLocaleLowerCase('vi')))
      .map(s => ({ label: s, value: s, type: 'local' }));
    setItems([...matchedHistory, ...local]);
    setOpen(matchedHistory.length + local.length > 0);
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
        const merged = [...matchedHistory, ...local, ...upstream].filter(item => {
          const key = item.value.toLocaleLowerCase('vi');
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        }).slice(0, 8);
        setItems(merged);
        setOpen(merged.length > 0);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setItems([...matchedHistory, ...local]);
          setOpen(matchedHistory.length + local.length > 0);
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
      setItems([...historyItems(), ...quickSuggestions()]);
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
            {items.map((item, index) => {
              const previousType = index > 0 ? items[index - 1].type : null;
              const showGroup = !query.trim() && item.type !== previousType
                && (item.type === 'history' || item.type === 'quick');
              return (
                <Fragment key={`${item.type}-${item.value}`}>
                  {showGroup && (
                    <li className="suggestion-heading">
                      {item.type === 'history' ? 'Tìm kiếm gần đây' : 'Gợi ý nhanh theo gu nhạc của bạn'}
                    </li>
                  )}
                  <li>
                    <button
                      type="button"
                      role="option"
                      aria-selected={activeIndex === index}
                      className={activeIndex === index ? 'is-active' : ''}
                      onMouseDown={event => event.preventDefault()}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => choose(item)}
                    >
                      {item.type === 'history' ? <IconHistory size={15} /> : item.type === 'quick' ? <IconSpark size={15} /> : <IconSearch size={15} />}
                      <span>{item.label}</span>
                    </button>
                  </li>
                </Fragment>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
