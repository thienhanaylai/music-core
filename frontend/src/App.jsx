import { useCallback, useEffect, useRef, useState } from 'react';
import { api, setUnauthorizedHandler } from './api';
import LoginScreen from './components/LoginScreen.jsx';
import SearchPage from './components/SearchPage.jsx';
import LocalLibrary from './components/LocalLibrary.jsx';
import QueuePanel from './components/QueuePanel.jsx';
import PlayerBar from './components/PlayerBar.jsx';
import {
  IconLogo, IconYoutube, IconDisc, IconQueue, IconLogout, IconHeadphones, IconCheck, IconClose
} from './icons.jsx';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export default function App() {
  const [auth, setAuth] = useState('checking');
  const [view, setView] = useState('search');
  const [player, setPlayer] = useState({ state: 'stopped', track: null, positionMs: 0, volume: null });
  const [queue, setQueue] = useState([]);
  const [options, setOptions] = useState({ repeat: false, random: false, consume: false });
  const [mopidy, setMopidy] = useState({ status: 'checking', version: null });
  const [live, setLive] = useState(false);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const volumeTimer = useRef(null);

  const notify = useCallback((message, tone = 'info') => {
    clearTimeout(toastTimer.current);
    setToast({ message, tone, id: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), 3400);
  }, []);

  useEffect(() => () => {
    clearTimeout(toastTimer.current);
    clearTimeout(volumeTimer.current);
  }, []);

  useEffect(() => setUnauthorizedHandler(() => {
    setLive(false);
    setAuth('loggedout');
  }), []);

  useEffect(() => {
    let cancelled = false;
    api('/session')
      .then(() => { if (!cancelled) setAuth('loggedin'); })
      .catch(() => { if (!cancelled) setAuth('loggedout'); });
    return () => { cancelled = true; };
  }, []);

  const refreshPlayer = useCallback(async () => {
    try {
      const data = await api('/player');
      if (data && typeof data === 'object') {
        setPlayer(prev => ({
          state: data.state || 'stopped',
          track: data.track || null,
          positionMs: Number.isFinite(data.positionMs) ? data.positionMs : 0,
          volume: Number.isFinite(data.volume) ? data.volume : prev.volume
        }));
      }
    } catch (err) {
      if (err?.status !== 401) setMopidy({ status: 'offline', version: null });
    }
  }, []);

  const refreshQueue = useCallback(async () => {
    try {
      const data = await api('/queue');
      setQueue(Array.isArray(data) ? data : []);
    } catch {
      /* handled by global unauthorized handler */
    }
  }, []);

  const refreshOptions = useCallback(async () => {
    try {
      const data = await api('/queue/options');
      setOptions({ repeat: Boolean(data?.repeat), random: Boolean(data?.random), consume: Boolean(data?.consume) });
    } catch {
      /* ignore transient errors */
    }
  }, []);

  const checkReady = useCallback(async () => {
    try {
      const data = await api('/ready');
      setMopidy({ status: 'online', version: data?.mopidy || null });
    } catch (err) {
      if (err?.status !== 401) setMopidy({ status: 'offline', version: null });
    }
  }, []);

  useEffect(() => {
    if (auth !== 'loggedin') return undefined;
    refreshPlayer();
    refreshQueue();
    refreshOptions();
    checkReady();
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') refreshPlayer();
    }, 1000);
    return () => clearInterval(poll);
  }, [auth, refreshPlayer, refreshQueue, refreshOptions, checkReady]);

  useEffect(() => {
    if (auth !== 'loggedin') return undefined;
    let source;
    let timer = null;
    try {
      source = new EventSource('/api/v1/events');
    } catch {
      return undefined;
    }
    const refreshSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        refreshPlayer();
        refreshQueue();
        refreshOptions();
        checkReady();
      }, 180);
    };
    source.onopen = () => setLive(true);
    source.addEventListener('connected', () => setLive(true));
    source.addEventListener('disconnected', () => setLive(false));
    source.onerror = () => setLive(false);
    const events = [
      'tracklist_changed', 'playback_state_changed', 'track_playback_started', 'track_playback_ended',
      'track_playback_paused', 'track_playback_resumed', 'seeked', 'volume_changed', 'mute_changed', 'options_changed'
    ];
    events.forEach(name => source.addEventListener(name, refreshSoon));
    return () => {
      clearTimeout(timer);
      source.close();
      setLive(false);
    };
  }, [auth, refreshPlayer, refreshQueue, refreshOptions, checkReady]);

  const handleLogin = useCallback(() => {
    setAuth('loggedin');
    notify('Đăng nhập thành công. Chúc bạn nghe nhạc vui vẻ!', 'success');
  }, [notify]);

  const handleLogout = useCallback(async () => {
    try {
      await api('/logout', { method: 'POST' });
    } catch {
      /* still show login screen */
    }
    setLive(false);
    setQueue([]);
    setOptions({ repeat: false, random: false, consume: false });
    setPlayer({ state: 'stopped', track: null, positionMs: 0, volume: null });
    setAuth('loggedout');
  }, []);

  const runPlayerAction = useCallback(async (path, body) => {
    try {
      await api(path, body === undefined ? { method: 'POST' } : { method: 'POST', body });
      await sleep(140);
      await Promise.all([refreshPlayer(), refreshQueue()]);
    } catch (err) {
      if (err?.status !== 401) notify(err?.message || 'Thao tác trình phát thất bại.', 'error');
    }
  }, [notify, refreshPlayer, refreshQueue]);

  const handlePlayPause = useCallback(() => {
    if (player.state === 'playing') {
      runPlayerAction('/player/pause');
    } else if (player.state === 'paused') {
      runPlayerAction('/player/resume');
    } else if (queue.length === 0) {
      notify('Hàng đợi đang trống — thêm bài từ Thư viện local trước nhé.', 'info');
    } else {
      runPlayerAction('/player/play', {});
    }
  }, [player.state, queue.length, runPlayerAction, notify]);

  const handleStop = useCallback(() => {
    if (player.state !== 'stopped') runPlayerAction('/player/stop');
  }, [player.state, runPlayerAction]);

  const handleNext = useCallback(() => runPlayerAction('/player/next'), [runPlayerAction]);
  const handlePrev = useCallback(() => runPlayerAction('/player/previous'), [runPlayerAction]);

  const handleSeek = useCallback(async positionMs => {
    const value = Math.max(0, Math.round(positionMs));
    setPlayer(prev => ({ ...prev, positionMs: value }));
    try {
      await api('/player/seek', { method: 'PUT', body: { positionMs: value } });
    } catch (err) {
      if (err?.status !== 401) notify(err?.message || 'Không thể tua bài hát.', 'error');
      refreshPlayer();
    }
  }, [notify, refreshPlayer]);

  const handleVolume = useCallback(volume => {
    const value = Math.min(100, Math.max(0, Math.round(volume)));
    setPlayer(prev => ({ ...prev, volume: value }));
    clearTimeout(volumeTimer.current);
    volumeTimer.current = setTimeout(async () => {
      try {
        await api('/player/volume', { method: 'PUT', body: { volume: value } });
      } catch (err) {
        if (err?.status !== 401) notify(err?.message || 'Không thể đổi âm lượng.', 'error');
        refreshPlayer();
      }
    }, 180);
  }, [notify, refreshPlayer]);

  const handleQueuePlay = useCallback(async tlid => {
    try {
      await api('/player/play', { method: 'POST', body: { tlid } });
      await sleep(140);
      await Promise.all([refreshPlayer(), refreshQueue()]);
    } catch (err) {
      if (err?.status !== 401) notify(err?.message || 'Không thể phát bài này.', 'error');
    }
  }, [notify, refreshPlayer, refreshQueue]);

  const handleRemove = useCallback(async tlid => {
    try {
      await api(`/queue/${tlid}`, { method: 'DELETE' });
      await Promise.all([refreshQueue(), refreshPlayer()]);
    } catch (err) {
      if (err?.status !== 401) notify(err?.message || 'Không thể xoá bài khỏi hàng đợi.', 'error');
    }
  }, [notify, refreshQueue, refreshPlayer]);

  const handleClear = useCallback(async () => {
    if (!queue.length) return;
    try {
      await api('/queue', { method: 'DELETE' });
      await Promise.all([refreshQueue(), refreshPlayer()]);
      notify('Đã xoá toàn bộ hàng đợi.', 'info');
    } catch (err) {
      if (err?.status !== 401) notify(err?.message || 'Không thể xoá hàng đợi.', 'error');
    }
  }, [queue.length, notify, refreshQueue, refreshPlayer]);

  const handleToggleOption = useCallback(async key => {
    const next = !options[key];
    setOptions(prev => ({ ...prev, [key]: next }));
    try {
      await api('/queue/options', { method: 'PUT', body: { [key]: next } });
      await refreshOptions();
    } catch (err) {
      setOptions(prev => ({ ...prev, [key]: !next }));
      if (err?.status !== 401) notify(err?.message || 'Không thể đổi tuỳ chọn phát.', 'error');
    }
  }, [options, refreshOptions, notify]);

  const handlePlayNow = useCallback(async uri => {
    const added = await api('/queue', { method: 'POST', body: { uri } });
    const tlid = Array.isArray(added) && added[0]?.tlid;
    if (Number.isInteger(tlid)) {
      await api('/player/play', { method: 'POST', body: { tlid } });
    }
    await sleep(160);
    await Promise.all([refreshQueue(), refreshPlayer()]);
    notify('Đang phát bài hát trên loa server.', 'success');
  }, [refreshQueue, refreshPlayer, notify]);

  const handleAddToQueue = useCallback(async uri => {
    await api('/queue', { method: 'POST', body: { uri } });
    await refreshQueue();
    notify('Đã thêm bài vào hàng đợi.', 'success');
  }, [refreshQueue, notify]);

  if (auth === 'checking') {
    return (
      <div className="boot-screen">
        <IconLogo size={56} />
        <div className="spinner" />
        <p>Đang kiểm tra phiên đăng nhập…</p>
      </div>
    );
  }

  if (auth === 'loggedout') {
    return <LoginScreen onLogin={handleLogin} />;
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <IconLogo size={40} className="brand-logo" />
          <div className="brand-text">
            <h1>Music Core</h1>
            <span>Tìm kiếm YouTube Music &amp; phát nhạc local</span>
          </div>
        </div>
        <div className="topbar-right">
          <span className={`status-pill status-pill--${mopidy.status}`} title={mopidy.status === 'online' ? 'Kết nối Mopidy thành công' : 'Không kết nối được Mopidy'}>
            <i className="status-dot" />
            Mopidy {mopidy.status === 'online' ? (mopidy.version ? mopidy.version.replace(/^Mopidy\s*/i, '') : 'online') : (mopidy.status === 'checking' ? 'đang kiểm tra…' : 'offline')}
          </span>
          <button type="button" className="btn btn-ghost" onClick={handleLogout} title="Đăng xuất khỏi phiên này">
            <IconLogout size={17} /> Đăng xuất
          </button>
        </div>
      </header>

      <div className="app-layout">
        <aside className="sidebar">
          <nav className="nav-tabs" aria-label="Điều hướng chính">
            <button
              type="button"
              className={`nav-item ${view === 'search' ? 'nav-item--active' : ''}`}
              onClick={() => setView('search')}
              aria-current={view === 'search' ? 'page' : undefined}
            >
              <span className="nav-icon"><IconYoutube size={20} /></span>
              <span className="nav-copy">
                <strong>Khám phá</strong>
                <small>YouTube Music</small>
              </span>
            </button>
            <button
              type="button"
              className={`nav-item ${view === 'local' ? 'nav-item--active' : ''}`}
              onClick={() => setView('local')}
              aria-current={view === 'local' ? 'page' : undefined}
            >
              <span className="nav-icon"><IconDisc size={20} /></span>
              <span className="nav-copy">
                <strong>Thư viện local</strong>
                <small>Phát qua loa server</small>
              </span>
            </button>
          </nav>

          <div className="sidebar-card">
            <div className="sidebar-card-title"><IconHeadphones size={16} /> Loa máy chủ</div>
            <p>Mopidy phát file local trực tiếp qua Alsa <code>hw:0,0</code>.</p>
            <div className="sidebar-stats">
              <div>
                <span>Hàng đợi</span>
                <strong>{queue.length}</strong>
              </div>
              <div>
                <span>Realtime</span>
                <strong className={live ? 'text-success' : 'text-muted'}>{live ? 'Trực tiếp' : 'Đang chờ'}</strong>
              </div>
            </div>
          </div>
        </aside>

        <main className="main-content">
          {view === 'search'
            ? <SearchPage notify={notify} />
            : <LocalLibrary notify={notify} onPlayNow={handlePlayNow} onAddToQueue={handleAddToQueue} />}
        </main>

        <aside className="queue-column">
          <QueuePanel
            queue={queue}
            player={player}
            options={options}
            onPlay={handleQueuePlay}
            onRemove={handleRemove}
            onClear={handleClear}
            onToggleOption={handleToggleOption}
          />
        </aside>
      </div>

      <PlayerBar
        player={player}
        onPlayPause={handlePlayPause}
        onStop={handleStop}
        onNext={handleNext}
        onPrev={handlePrev}
        onSeek={handleSeek}
        onVolume={handleVolume}
      />

      {toast && (
        <div className={`toast toast--${toast.tone}`} role="status" key={toast.id}>
          {toast.tone === 'success' ? <IconCheck size={17} /> : <IconClose size={17} />}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
