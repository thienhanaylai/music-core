import { useEffect, useState } from 'react';
import { formatClock, formatMs, trackArtists, trackTitle, trackDurationMs } from '../utils';
import EqualizerPanel from './EqualizerPanel.jsx';
import {
  IconPlay, IconPause, IconStop, IconNext, IconPrev, IconVolume, IconMute, IconMusic, IconDisc, IconEqualizer
} from '../icons';

function deriveThumbnail(track) {
  const explicit = track?.thumbnail || track?.album?.images?.[0]?.uri;
  if (explicit) return explicit;
  const uri = String(track?.uri || '');
  if (uri.startsWith('youtube:video')) {
    const match = /^youtube:video(?::([A-Za-z0-9_-]{11})|\/.+\.([A-Za-z0-9_-]{11}))$/.exec(uri);
    const videoId = match?.[1] || match?.[2];
    if (videoId) return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  }
  return null;
}

export default function PlayerBar({ player, onPlayPause, onStop, onNext, onPrev, onSeek, onVolume, onOpenTrackDetail }) {
  const track = player?.track || null;
  const state = player?.state || 'stopped';
  const durationMs = trackDurationMs(track);
  const positionMs = Number.isFinite(player?.positionMs) ? player.positionMs : 0;
  const thumbnail = deriveThumbnail(track);
  const canOpenDetail = Boolean(track && onOpenTrackDetail);

  const [seekValue, setSeekValue] = useState(0);
  const [seeking, setSeeking] = useState(false);
  const [volume, setVolume] = useState(Number.isFinite(player?.volume) ? player.volume : 0);
  const [eqOpen, setEqOpen] = useState(false);
  const [artBroken, setArtBroken] = useState(false);

  useEffect(() => {
    setArtBroken(false);
  }, [thumbnail]);

  useEffect(() => {
    if (!seeking) setSeekValue(Math.min(Math.max(positionMs, 0), durationMs || 0));
  }, [positionMs, durationMs, seeking]);

  useEffect(() => {
    if (Number.isFinite(player?.volume)) setVolume(player.volume);
  }, [player?.volume]);

  const disabledSeek = !track || state === 'stopped' || durationMs <= 0;
  const progressPct = durationMs > 0 ? Math.min(100, Math.max(0, (seekValue / durationMs) * 100)) : 0;
  const volumePct = Math.min(100, Math.max(0, volume));
  const stateLabel = state === 'playing' ? 'Đang phát' : state === 'paused' ? 'Tạm dừng' : 'Đã dừng';

  function commitSeek() {
    setSeeking(false);
    if (disabledSeek) return;
    const value = Math.round(seekValue);
    onSeek(value);
  }

  return (
    <footer className="player-bar" aria-label="Trình phát nhạc">
      <div className="player-track">
        <button
          type="button"
          className="player-track-main"
          onClick={() => { if (canOpenDetail) onOpenTrackDetail(); }}
          disabled={!canOpenDetail}
          title={canOpenDetail ? 'Mở chi tiết bài đang phát' : undefined}
          aria-label={canOpenDetail ? `Mở chi tiết bài đang phát: ${trackTitle(track)}` : 'Chưa có bài đang phát'}
        >
          <span className={`player-art ${state === 'playing' ? 'is-playing' : ''}`} aria-hidden="true">
            {track ? (
              thumbnail && !artBroken ? (
                <img src={thumbnail} alt="" referrerPolicy="no-referrer" onError={() => setArtBroken(true)} />
              ) : <IconDisc size={30} />
            ) : <IconMusic size={26} />}
          </span>
          <span className="player-track-info">
            <span className="player-track-title" title={trackTitle(track)}>{track ? trackTitle(track) : 'Chưa phát bài nào'}</span>
            <span className="player-track-sub" title={trackArtists(track)}>
              {track ? trackArtists(track) : 'Chọn một bài trong Thư viện local để bắt đầu'}
            </span>
          </span>
          <span className={`state-pill state-pill--${state}`}>{stateLabel}</span>
        </button>
      </div>

      <div className="player-controls">
        <button type="button" className="control-button" onClick={onPrev} aria-label="Bài trước" title="Bài trước">
          <IconPrev size={18} />
        </button>
        <button
          type="button"
          className="control-button control-button--play"
          onClick={onPlayPause}
          aria-label={state === 'playing' ? 'Tạm dừng' : 'Phát'}
          title={state === 'playing' ? 'Tạm dừng' : 'Phát'}
        >
          {state === 'playing' ? <IconPause size={20} /> : <IconPlay size={20} />}
        </button>
        <button type="button" className="control-button" onClick={onStop} aria-label="Dừng" title="Dừng" disabled={state === 'stopped'}>
          <IconStop size={17} />
        </button>
        <button type="button" className="control-button" onClick={onNext} aria-label="Bài tiếp theo" title="Bài tiếp theo">
          <IconNext size={18} />
        </button>
      </div>

      <div className="player-progress">
        <span className="time-label">{formatClock(seekValue / 1000)}</span>
        <input
          type="range"
          className="range range--progress"
          min="0"
          max={durationMs || 0}
          step="1000"
          value={disabledSeek ? 0 : seekValue}
          disabled={disabledSeek}
          aria-label="Tiến độ bài hát"
          style={{ '--pct': `${progressPct}%` }}
          onPointerDown={() => setSeeking(true)}
          onPointerUp={commitSeek}
          onTouchStart={() => setSeeking(true)}
          onTouchEnd={commitSeek}
          onKeyUp={commitSeek}
          onBlur={() => { if (seeking) commitSeek(); }}
          onChange={event => {
            setSeeking(true);
            setSeekValue(Number(event.target.value));
          }}
        />
        <span className="time-label time-label--right">{formatMs(durationMs)}</span>
      </div>

      <div className="player-volume">
        <button
          type="button"
          className={`icon-button volume-icon eq-toggle ${eqOpen ? 'is-active' : ''}`}
          onClick={() => setEqOpen(open => !open)}
          aria-label="Mở equalizer 10 băng tần"
          title="Equalizer 10 băng tần"
          aria-expanded={eqOpen}
          aria-haspopup="dialog"
        >
          <IconEqualizer size={20} />
        </button>
        <button
          type="button"
          className="icon-button volume-icon"
          onClick={() => onVolume(volume > 0 ? 0 : 80)}
          aria-label={volume > 0 ? 'Tắt tiếng' : 'Bật tiếng'}
          title={volume > 0 ? 'Tắt tiếng' : 'Bật tiếng'}
        >
          {volume > 0 ? <IconVolume size={20} /> : <IconMute size={20} />}
        </button>
        <input
          type="range"
          className="range range--volume"
          min="0"
          max="100"
          step="1"
          value={volume}
          aria-label="Âm lượng"
          style={{ '--pct': `${volumePct}%` }}
          onChange={event => {
            const next = Number(event.target.value);
            setVolume(next);
            onVolume(next);
          }}
        />
        <span className="volume-value">{volume}</span>
      </div>
      {eqOpen && <EqualizerPanel onClose={() => setEqOpen(false)} />}
    </footer>
  );
}
