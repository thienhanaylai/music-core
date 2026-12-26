import { useEffect, useState } from 'react';
import { IconHistory, IconSearch, IconTrash, IconMusic, IconDisc } from '../icons.jsx';

function PlayedThumb({ item }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [item.thumbnail]);
  if (!item.thumbnail || broken) {
    return <span className="sidebar-history-thumb sidebar-history-thumb--icon">{item.source === 'local' ? <IconDisc size={15} /> : <IconMusic size={15} />}</span>;
  }
  return (
    <span className="sidebar-history-thumb">
      <img
        src={item.thumbnail}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
      />
    </span>
  );
}

export default function SidebarHistory({
  history,
  onPlayPlayed,
  onSearch,
  onClearPlayed,
  onClearSearch
}) {
  const played = Array.isArray(history?.played) ? history.played : [];
  const searches = Array.isArray(history?.searches) ? history.searches : [];

  return (
    <>
      <section className="sidebar-history" aria-label="Lịch sử đã nghe">
        <div className="sidebar-history-head">
          <span className="sidebar-history-title"><IconHistory size={15} /> Lịch sử đã nghe</span>
          {played.length > 0 && (
            <button
              type="button"
              className="icon-button sidebar-history-clear"
              onClick={onClearPlayed}
              title="Xoá lịch sử đã nghe"
              aria-label="Xoá lịch sử đã nghe"
            >
              <IconTrash size={14} />
            </button>
          )}
        </div>
        {played.length === 0 ? (
          <p className="sidebar-history-empty">Chưa có bài nào được phát.</p>
        ) : (
          <div className="sidebar-history-list">
            {played.slice(0, 15).map(item => (
              <button
                type="button"
                key={item.uri}
                className="sidebar-history-item"
                onClick={() => onPlayPlayed(item)}
                title={item.title}
              >
                <PlayedThumb item={item} />
                <span className="sidebar-history-copy">
                  <strong>{item.title}</strong>
                  <small>{item.artists?.length ? item.artists.join(', ') : (item.source === 'local' ? 'Thư viện local' : (item.source === 'soundcloud' ? 'SoundCloud' : 'YouTube'))}</small>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="sidebar-history" aria-label="Lịch sử tìm kiếm">
        <div className="sidebar-history-head">
          <span className="sidebar-history-title"><IconSearch size={15} /> Lịch sử tìm kiếm</span>
          {searches.length > 0 && (
            <button
              type="button"
              className="icon-button sidebar-history-clear"
              onClick={onClearSearch}
              title="Xoá lịch sử tìm kiếm"
              aria-label="Xoá lịch sử tìm kiếm"
            >
              <IconTrash size={14} />
            </button>
          )}
        </div>
        {searches.length === 0 ? (
          <p className="sidebar-history-empty">Chưa có từ khoá nào được tìm.</p>
        ) : (
          <div className="sidebar-history-list">
            {searches.slice(0, 15).map(item => (
              <button
                type="button"
                key={item.query.toLocaleLowerCase('vi')}
                className="sidebar-history-item sidebar-history-item--search"
                onClick={() => onSearch(item.query, item.source || 'youtube')}
                title={`Tìm lại “${item.query}”${item.source === 'soundcloud' ? ' trên SoundCloud' : ''}`}
              >
                <span className="sidebar-history-thumb sidebar-history-thumb--icon"><IconSearch size={14} /></span>
                <span className="sidebar-history-copy">
                  <strong>{item.query}</strong>
                  <small>{item.source === 'soundcloud' ? 'SoundCloud' : 'YouTube'}</small>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
