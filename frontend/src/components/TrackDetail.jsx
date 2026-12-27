import { useEffect, useState } from 'react';
import { api } from '../api';
import {
  formatClock, formatMs, mediaUri, sameTrackUri, trackArtists, trackDurationMs, trackTitle, youtubeIdFromUri
} from '../utils';
import {
  IconArrowLeft, IconPlay, IconPlus, IconMusic, IconDisc, IconYoutube, IconSoundCloud, IconQueue, IconRefresh
} from '../icons.jsx';

function SourcePill({ source }) {
  if (source === 'soundcloud') return <span className="source-pill source-pill--soundcloud"><IconSoundCloud size={13} /> SoundCloud</span>;
  if (source === 'local') return <span className="source-pill source-pill--local"><IconDisc size={13} /> Local</span>;
  return <span className="source-pill source-pill--youtube"><IconYoutube size={13} /> YouTube</span>;
}

function durationMsOf(track) {
  if (Number.isFinite(track?.length)) return track.length;
  if (Number.isFinite(track?.durationSeconds)) return track.durationSeconds * 1000;
  return 0;
}

function QueueThumb({ track }) {
  const videoId = youtubeIdFromUri(track?.uri)
    || (/^[A-Za-z0-9_-]{11}$/.test(track?.id ?? '') ? track.id : null);
  const src = track?.thumbnail || (videoId ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : null);
  if (!src) {
    return <span className="track-detail-queue-art track-detail-queue-art--placeholder" aria-hidden="true"><IconMusic size={18} /></span>;
  }
  return (
    <span className="track-detail-queue-art" aria-hidden="true">
      <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" />
    </span>
  );
}

export default function TrackDetail({ track, player, queue = [], onBack, onPlayNow, onAddToQueue, onPlayPlaylist, onSeek, notify }) {
  const [busy, setBusy] = useState('');
  const [coverBroken, setCoverBroken] = useState(false);
  const [seeking, setSeeking] = useState(false);
  const [seekValue, setSeekValue] = useState(0);
  const [playlistItems, setPlaylistItems] = useState([]);
  const [playlistLoading, setPlaylistLoading] = useState(false);
  const [playlistError, setPlaylistError] = useState('');
  const [playlistReload, setPlaylistReload] = useState(0);

  const uri = track?.uri || (track ? mediaUri(track) : '');
  const title = track?.title || track?.name || 'Không rõ tên bài';
  const artists = Array.isArray(track?.artists)
    ? track.artists.map(artist => (typeof artist === 'string' ? artist : artist?.name)).filter(Boolean)
    : [];
  const source = track?.source === 'soundcloud' || String(uri).startsWith('soundcloud:track:')
    ? 'soundcloud'
    : (track?.source === 'local' || String(uri).startsWith('local:track:')) ? 'local' : 'youtube';
  const durationSeconds = Number.isFinite(track?.durationSeconds)
    ? track.durationSeconds
    : (Number.isFinite(track?.length) ? Math.round(track.length / 1000) : null);
  const badgeLabel = track?.isLive
    ? '🔴 Livestream'
    : Number.isFinite(durationSeconds)
      ? formatClock(durationSeconds)
      : (track?.isPlaylist ? 'Tuyển tập' : '');
  const thumbnail = coverBroken ? null : track?.thumbnail;
  const album = typeof track?.album === 'string' ? track.album : track?.album?.name || null;
  const isCurrent = sameTrackUri(uri, player?.track?.uri);
  const spinning = isCurrent && player?.state === 'playing';

  const playerDurationMs = isCurrent ? trackDurationMs(player?.track) : 0;
  const durationMs = Number.isFinite(durationSeconds) && durationSeconds > 0
    ? Math.round(durationSeconds * 1000)
    : playerDurationMs;
  const rawPositionMs = isCurrent && Number.isFinite(player?.positionMs) ? player.positionMs : 0;
  const positionMs = Math.min(Math.max(rawPositionMs, 0), Math.max(durationMs, 0));
  const timelineEnabled = Boolean(isCurrent && durationMs > 0 && player?.state !== 'stopped' && typeof onSeek === 'function');
  const progressPct = durationMs > 0 ? Math.min(100, Math.max(0, (seekValue / durationMs) * 100)) : 0;
  const timelineValue = timelineEnabled ? seekValue : 0;
  const timelineStartLabel = timelineEnabled ? formatClock(seekValue / 1000) : formatClock(positionMs / 1000);
  const timelineEndLabel = durationMs > 0
    ? formatMs(durationMs)
    : (track?.isLive ? 'Livestream' : '—');

  const queueEntries = Array.isArray(queue) ? queue : [];
  const currentQueueIndex = player?.track?.uri
    ? queueEntries.findIndex(entry => sameTrackUri(entry?.track?.uri, player.track.uri))
    : -1;
  const upcomingEntries = currentQueueIndex >= 0
    ? queueEntries.slice(currentQueueIndex + 1)
    : (player?.track?.uri
      ? queueEntries.filter(entry => !sameTrackUri(entry?.track?.uri, player.track.uri))
      : queueEntries);
  const nextEntry = upcomingEntries[0] || null;
  const isPlaylistDetail = Boolean(track?.isPlaylist && track?.playlistId);
  const showQueueSection = !(isPlaylistDetail && !isCurrent && queueEntries.length === 0);
  const playLabel = track?.isPlaylist
    ? (isCurrent && player?.state === 'playing' ? 'Phát lại playlist' : 'Phát cả playlist')
    : (isCurrent && player?.state === 'playing' ? 'Phát lại' : 'Phát ngay');

  useEffect(() => {
    setBusy('');
    setCoverBroken(false);
    setSeeking(false);
  }, [track?.id, track?.uri, track?.title]);

  useEffect(() => {
    setPlaylistItems([]);
    setPlaylistError('');
    setPlaylistLoading(false);
    if (!track?.isPlaylist || !track?.playlistId) return undefined;
    const controller = new AbortController();
    const params = new URLSearchParams({ videoId: track.id });
    if (track.playlistParams) params.set('params', track.playlistParams);
    setPlaylistLoading(true);
    api(`/playlists/${encodeURIComponent(track.playlistId)}?${params.toString()}`, { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;
        setPlaylistItems(Array.isArray(data?.items) ? data.items : []);
      })
      .catch(error => {
        if (error?.name === 'AbortError') return;
        setPlaylistError(error?.message || 'Không tải được danh sách playlist.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setPlaylistLoading(false);
      });
    return () => controller.abort();
  }, [track?.isPlaylist, track?.playlistId, track?.playlistParams, track?.id, playlistReload]);

  useEffect(() => {
    if (!seeking) setSeekValue(positionMs);
  }, [positionMs, durationMs, seeking]);

  useEffect(() => {
    const onKeyDown = event => { if (event.key === 'Escape') onBack?.(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBack]);

  function commitSeek(value = seekValue) {
    setSeeking(false);
    if (!timelineEnabled) return;
    onSeek?.(Math.round(Number(value) || 0));
  }

  async function handlePlay() {
    if (!uri || busy) return;
    setBusy('play');
    try {
      if (track?.isPlaylist && track?.playlistId && onPlayPlaylist) {
        await onPlayPlaylist(track);
      } else {
        await onPlayNow(uri, track);
      }
    } catch (err) {
      notify?.(err?.message || 'Không thể phát bài hát.', 'error');
    } finally {
      setBusy('');
    }
  }

  async function handleAdd() {
    if (!uri || busy) return;
    setBusy('add');
    try {
      await onAddToQueue(uri);
    } catch (err) {
      notify?.(err?.message || 'Không thể thêm vào hàng đợi.', 'error');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="track-detail view-stack">
      <button type="button" className="btn btn-ghost track-detail-back" onClick={onBack}>
        <IconArrowLeft size={18} /> Quay lại
      </button>

      <section className="track-detail-hero" aria-label={`Chi tiết bài hát ${title}`}>
        {thumbnail && (
          <div className="track-detail-backdrop" aria-hidden="true">
            <img src={thumbnail} alt="" referrerPolicy="no-referrer" />
          </div>
        )}
        <div className="track-detail-content">
          <div className={`track-vinyl ${spinning ? 'is-spinning' : ''}`} aria-hidden="true">
            <div className="track-vinyl-cover">
              {thumbnail ? (
                <img src={thumbnail} alt="" referrerPolicy="no-referrer" onError={() => setCoverBroken(true)} />
              ) : (
                <span className="track-vinyl-placeholder"><IconMusic size={48} /></span>
              )}
            </div>
            <span className="track-vinyl-hole" />
          </div>

          <div className="track-detail-info">
            <div className="track-detail-topline">
              <SourcePill source={source} />
              {badgeLabel && <span className={`track-detail-badge ${track?.isLive ? 'is-live' : ''}`}>{badgeLabel}</span>}
              {isCurrent && (
                <span className="track-detail-playing">
                  <span className={`eq-bars ${player?.state === 'playing' ? 'is-playing' : ''}`} aria-hidden="true"><i /><i /><i /></span>
                  {player?.state === 'playing' ? 'Đang phát' : 'Đang chọn'}
                </span>
              )}
            </div>
            <h1>{title}</h1>
            <p className="track-detail-artists">{artists.length ? artists.join(', ') : 'Không rõ nghệ sĩ'}</p>
            {album && <p className="track-detail-album">{album}</p>}

            <div className="track-detail-actions">
              <button type="button" className="btn btn-primary btn-lg" onClick={handlePlay} disabled={Boolean(busy)}>
                {busy === 'play' ? <span className="spinner spinner--dark" /> : <IconPlay size={18} />}
                {playLabel}
              </button>
              <button type="button" className="btn btn-secondary btn-lg" onClick={handleAdd} disabled={Boolean(busy)}>
                {busy === 'add' ? <span className="spinner" /> : <IconPlus size={18} />}
                Thêm vào hàng đợi
              </button>
            </div>

            <div className={`track-detail-timeline ${timelineEnabled ? 'is-enabled' : ''}`}>
              <span className="track-detail-time">{timelineStartLabel}</span>
              <input
                type="range"
                className="range track-detail-range"
                min="0"
                max={durationMs || 0}
                step="1000"
                value={timelineValue}
                disabled={!timelineEnabled}
                aria-label="Tiến độ bài hát"
                title={timelineEnabled ? 'Kéo để tua bài hát' : 'Bấm Phát ngay để tua bài hát'}
                style={{ '--pct': `${progressPct}%` }}
                onPointerDown={() => setSeeking(true)}
                onPointerUp={event => commitSeek(event.currentTarget.value)}
                onTouchStart={() => setSeeking(true)}
                onTouchEnd={event => commitSeek(event.currentTarget.value)}
                onKeyUp={event => commitSeek(event.currentTarget.value)}
                onBlur={() => { if (seeking) commitSeek(); }}
                onChange={event => {
                  setSeeking(true);
                  setSeekValue(Number(event.target.value));
                }}
              />
              <span className="track-detail-time track-detail-time--right">{timelineEndLabel}</span>
            </div>
          </div>
        </div>
      </section>

      {isPlaylistDetail && (
        <section className="track-detail-queue track-detail-playlist" aria-label="Danh sách bài hát trong playlist">
          <div className="track-detail-queue-head">
            <div>
              <div className="eyebrow"><IconQueue size={15} /> Playlist</div>
              <h2>Bài hát trong playlist</h2>
              <p>
                {playlistLoading
                  ? 'Đang tải danh sách playlist…'
                  : playlistError
                    ? playlistError
                    : `${playlistItems.length} bài hát sẽ được phát khi bấm “Phát cả playlist”.`}
              </p>
            </div>
            <span className="track-detail-queue-count">
              {playlistLoading ? 'Đang tải…' : `${playlistItems.length} bài`}
            </span>
          </div>

          {playlistLoading && (
            <div className="track-detail-playlist-loading" aria-busy="true">
              {Array.from({ length: 4 }).map((_, index) => (
                <div className="track-detail-queue-item" key={index}>
                  <span className="track-detail-queue-index skeleton" />
                  <span className="track-detail-queue-art skeleton" />
                  <span className="track-detail-queue-copy">
                    <span className="skeleton skeleton-line skeleton-line--long" />
                    <span className="skeleton skeleton-line skeleton-line--short" />
                  </span>
                </div>
              ))}
            </div>
          )}

          {!playlistLoading && playlistError && (
            <div className="callout callout--error track-detail-playlist-error" role="alert">
              <span>Không tải được danh sách bài hát trong playlist này.</span>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => setPlaylistReload(value => value + 1)}>
                <IconRefresh size={14} /> Thử lại
              </button>
            </div>
          )}

          {!playlistLoading && !playlistError && playlistItems.length > 0 && (
            <ol className="track-detail-queue-list track-detail-playlist-list">
              {playlistItems.map((item, index) => {
                const itemTitle = item.title || item.name || 'Không rõ tên bài';
                const itemArtists = trackArtists(item);
                return (
                  <li key={item.id || index} className={`track-detail-queue-item ${index === 0 ? 'is-next' : ''}`}>
                    <span className="track-detail-queue-index" aria-hidden="true">
                      {index === 0 ? <IconPlay size={13} /> : index + 1}
                    </span>
                    <QueueThumb track={item} />
                    <span className="track-detail-queue-copy">
                      <strong title={itemTitle}>{itemTitle}</strong>
                      <small title={itemArtists}>{index === 0 ? `Mở đầu · ${itemArtists}` : itemArtists}</small>
                    </span>
                    <span className="track-detail-queue-duration">{formatMs(durationMsOf(item))}</span>
                  </li>
                );
              })}
            </ol>
          )}

          {!playlistLoading && !playlistError && playlistItems.length === 0 && (
            <p className="track-detail-queue-empty">Playlist này không có bài hát khả dụng.</p>
          )}
        </section>
      )}

      {showQueueSection && (
        <section className="track-detail-queue" aria-label="Hàng đợi và bài tiếp theo">
        <div className="track-detail-queue-head">
          <div>
            <div className="eyebrow"><IconQueue size={15} /> Hàng đợi</div>
            <h2>Tiếp theo sẽ phát</h2>
            <p>
              {nextEntry
                ? `Bài kế tiếp: ${trackTitle(nextEntry.track || {})}`
                : (queueEntries.length ? 'Không còn bài nào sau bài đang phát.' : 'Hàng đợi đang trống.')}
            </p>
          </div>
          <span className="track-detail-queue-count">{queueEntries.length} bài trong hàng đợi</span>
        </div>

        {player?.track && (
          <div className="track-detail-queue-now">
            <span className="track-detail-queue-now-pill">
              <span className={`eq-bars ${player?.state === 'playing' ? 'is-playing' : ''}`} aria-hidden="true"><i /><i /><i /></span>
              Đang phát
            </span>
            <QueueThumb track={player.track} />
            <span className="track-detail-queue-copy">
              <strong title={trackTitle(player.track)}>{trackTitle(player.track)}</strong>
              <small title={trackArtists(player.track)}>{trackArtists(player.track)}</small>
            </span>
            <span className="track-detail-queue-duration">{formatMs(trackDurationMs(player.track))}</span>
          </div>
        )}

        {upcomingEntries.length > 0 ? (
          <ol className="track-detail-queue-list">
            {upcomingEntries.map((entry, index) => {
              const queuedTrack = entry.track || {};
              const queuedTitle = trackTitle(queuedTrack);
              const queuedArtists = trackArtists(queuedTrack);
              return (
                <li key={entry.tlid ?? index} className={`track-detail-queue-item ${index === 0 ? 'is-next' : ''}`}>
                  <span className="track-detail-queue-index" aria-hidden="true">
                    {index === 0 ? <IconPlay size={13} /> : index + 1}
                  </span>
                  <QueueThumb track={queuedTrack} />
                  <span className="track-detail-queue-copy">
                    <strong title={queuedTitle}>{queuedTitle}</strong>
                    <small title={queuedArtists}>{index === 0 ? `Tiếp theo · ${queuedArtists}` : queuedArtists}</small>
                  </span>
                  <span className="track-detail-queue-duration">{formatMs(durationMsOf(queuedTrack))}</span>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="track-detail-queue-empty">Không còn bài nào tiếp theo trong hàng đợi.</p>
        )}
        </section>
      )}
    </div>
  );
}
