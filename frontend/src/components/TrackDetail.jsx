import { useEffect, useState } from 'react';
import { copyText, formatClock, mediaUri } from '../utils';
import {
  IconArrowLeft, IconPlay, IconPlus, IconCopy, IconCheck, IconMusic, IconDisc, IconYoutube, IconSoundCloud
} from '../icons.jsx';

function SourcePill({ source }) {
  if (source === 'soundcloud') return <span className="source-pill source-pill--soundcloud"><IconSoundCloud size={13} /> SoundCloud</span>;
  if (source === 'local') return <span className="source-pill source-pill--local"><IconDisc size={13} /> Local</span>;
  return <span className="source-pill source-pill--youtube"><IconYoutube size={13} /> YouTube</span>;
}

export default function TrackDetail({ track, player, onBack, onPlayNow, onAddToQueue, notify }) {
  const [busy, setBusy] = useState('');
  const [copied, setCopied] = useState(false);
  const [coverBroken, setCoverBroken] = useState(false);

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
  const isCurrent = Boolean(uri && player?.track?.uri === uri);
  const spinning = isCurrent && player?.state === 'playing';

  useEffect(() => {
    setBusy('');
    setCopied(false);
    setCoverBroken(false);
  }, [track?.id, track?.uri, track?.title]);

  useEffect(() => {
    const onKeyDown = event => { if (event.key === 'Escape') onBack?.(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBack]);

  async function handlePlay() {
    if (!uri || busy) return;
    setBusy('play');
    try {
      await onPlayNow(uri, track);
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

  async function handleCopy() {
    if (!track?.url) return;
    const copiedOk = await copyText(track.url);
    if (copiedOk) {
      setCopied(true);
      notify?.('Đã sao chép link.', 'success');
      setTimeout(() => setCopied(false), 2000);
    } else {
      notify?.('Không thể sao chép link.', 'error');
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
                {isCurrent && player?.state === 'playing' ? 'Phát lại' : 'Phát ngay'}
              </button>
              <button type="button" className="btn btn-secondary btn-lg" onClick={handleAdd} disabled={Boolean(busy)}>
                {busy === 'add' ? <span className="spinner" /> : <IconPlus size={18} />}
                Thêm vào hàng đợi
              </button>
              {track?.url && (
                <button
                  type="button"
                  className="btn btn-ghost btn-icon-only track-detail-copy"
                  onClick={handleCopy}
                  title="Sao chép link"
                  aria-label="Sao chép link bài hát"
                >
                  {copied ? <IconCheck size={18} /> : <IconCopy size={18} />}
                </button>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
