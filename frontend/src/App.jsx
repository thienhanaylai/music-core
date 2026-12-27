import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import RecommendationsPage from './components/RecommendationsPage.jsx';
import SearchPage from './components/SearchPage.jsx';
import LocalLibrary from './components/LocalLibrary.jsx';
import QueuePanel from './components/QueuePanel.jsx';
import PlayerBar from './components/PlayerBar.jsx';
import InstallHelp from './components/InstallHelp.jsx';
import HeaderSearch from './components/HeaderSearch.jsx';
import SidebarHistory from './components/SidebarHistory.jsx';
import TrackDetail from './components/TrackDetail.jsx';
import { sameTrackUri, youtubeIdFromUri, youtubeVideoUri } from './utils';
import {
  IconLogo, IconYoutube, IconDisc, IconQueue, IconCheck, IconClose, IconDownload, IconSpark
} from './icons.jsx';

function getInitialView() {
  const requested = new URLSearchParams(window.location.search).get('view');
  if (requested && ['recommend', 'search', 'local'].includes(requested)) return requested;
  if (requested === 'queue' && window.innerWidth <= 860) return 'queue';
  return 'recommend';
}

function toDetailTrack(item) {
  if (!item) return null;
  const artists = Array.isArray(item.artists)
    ? item.artists.map(artist => (typeof artist === 'string' ? artist : artist?.name)).filter(Boolean)
    : [];
  const uriValue = String(item.uri || '');
  let thumbnail = item.thumbnail || item.album?.images?.[0]?.uri || null;
  if (!thumbnail) {
    const videoId = youtubeIdFromUri(uriValue);
    if (videoId) thumbnail = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  }
  return {
    ...item,
    id: item.id || item.uri || item.url || item.name,
    uri: item.uri || '',
    title: item.title || item.name || 'Không rõ tên bài',
    artists,
    album: item.album?.name || (typeof item.album === 'string' ? item.album : null),
    durationSeconds: Number.isFinite(item.durationSeconds)
      ? item.durationSeconds
      : (Number.isFinite(item.length) ? Math.round(item.length / 1000) : null),
    thumbnail,
    source: item.source || (uriValue.startsWith('local:track:') ? 'local' : (uriValue.startsWith('soundcloud:track:') ? 'soundcloud' : 'youtube'))
  };
}

export default function App() {
  const [view, setView] = useState(getInitialView);
  const [detailTrack, setDetailTrack] = useState(null);
  const [searchRequest, setSearchRequest] = useState({ term: '', source: 'youtube', id: 0 });
  const [installPrompt, setInstallPrompt] = useState(null);
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [isStandalone, setIsStandalone] = useState(() =>
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true
  );
  const [player, setPlayer] = useState({ state: 'stopped', track: null, positionMs: 0, volume: null });
  const [queue, setQueue] = useState([]);
  const [options, setOptions] = useState({ repeat: false, random: false, consume: false });
  const [history, setHistory] = useState({ searches: [], played: [] });
  const [mopidy, setMopidy] = useState({ status: 'checking', version: null });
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

  useEffect(() => {
    const onBeforeInstall = event => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    const onInstalled = () => {
      setInstallPrompt(null);
      setIsStandalone(true);
      notify('Đã cài Pao Music làm ứng dụng!', 'success');
    };
    const media = window.matchMedia ? window.matchMedia('(display-mode: standalone)') : null;
    const onDisplayMode = event => setIsStandalone(Boolean(event.matches));
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    if (media?.addEventListener) media.addEventListener('change', onDisplayMode);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      if (media?.removeEventListener) media.removeEventListener('change', onDisplayMode);
    };
  }, [notify]);

  const goToView = useCallback(nextView => {
    setDetailTrack(null);
    setView(nextView);
  }, []);

  const openTrackDetail = useCallback(item => {
    const normalized = toDetailTrack(item);
    if (normalized) setDetailTrack(normalized);
  }, []);

  const handleHeaderSearch = useCallback((term, source = 'youtube') => {
    setDetailTrack(null);
    setSearchRequest(prev => ({ term, source: source === 'soundcloud' ? 'soundcloud' : 'youtube', id: prev.id + 1 }));
    setView('search');
  }, []);

  const openCurrentTrackDetail = useCallback(() => {
    const track = player?.track;
    if (!track) return;
    const historyItem = history.played.find(entry => sameTrackUri(entry.uri, track.uri));
    openTrackDetail({
      ...track,
      thumbnail: track.thumbnail || historyItem?.thumbnail || null,
      album: track.album || historyItem?.album || null,
      source: track.source || historyItem?.source
    });
  }, [player?.track, history.played, openTrackDetail]);

  const handleInstallClick = useCallback(async () => {
    if (!installPrompt) {
      setShowInstallHelp(true);
      return;
    }
    try {
      installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice?.outcome === 'accepted') notify('Ứng dụng đang được cài đặt…', 'success');
    } catch {
      setShowInstallHelp(true);
    } finally {
      setInstallPrompt(null);
    }
  }, [installPrompt, notify]);

  const refreshPlayer = useCallback(async () => {
    try {
      const data = await api('/player');
      if (data && typeof data === 'object') {
        setPlayer(prev => {
          const incoming = data.track || null;
          let track = incoming;
          if (incoming && prev.track && sameTrackUri(prev.track.uri, incoming.uri)) {
            track = {
              ...prev.track,
              ...incoming,
              thumbnail: incoming.thumbnail || prev.track.thumbnail || null,
              source: incoming.source || prev.track.source,
              durationSeconds: Number.isFinite(incoming.durationSeconds) ? incoming.durationSeconds : prev.track.durationSeconds,
              isLive: incoming.isLive ?? prev.track.isLive,
              isPlaylist: incoming.isPlaylist ?? prev.track.isPlaylist
            };
          }
          return {
            state: data.state || 'stopped',
            track,
            positionMs: Number.isFinite(data.positionMs) ? data.positionMs : 0,
            volume: Number.isFinite(data.volume) ? data.volume : prev.volume
          };
        });
        setMopidy(prev => (prev.status === 'offline' ? { ...prev, status: 'online' } : prev));
      }
    } catch {
      setMopidy({ status: 'offline', version: null });
    }
  }, []);

  const refreshQueue = useCallback(async () => {
    try {
      const data = await api('/queue');
      setQueue(Array.isArray(data) ? data : []);
    } catch {
      /* transient errors are retried by SSE/polling */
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
    } catch {
      setMopidy({ status: 'offline', version: null });
    }
  }, []);

  const applyHistory = useCallback(data => {
    setHistory({
      searches: Array.isArray(data?.searches) ? data.searches : [],
      played: Array.isArray(data?.played) ? data.played : []
    });
  }, []);

  const refreshHistory = useCallback(async () => {
    try {
      const data = await api('/history');
      applyHistory(data);
    } catch {
      /* history endpoint is optional during rolling deployments */
    }
  }, [applyHistory]);

  useEffect(() => {
    refreshPlayer();
    refreshQueue();
    refreshOptions();
    checkReady();
    refreshHistory();
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') refreshPlayer();
    }, 1000);
    return () => clearInterval(poll);
  }, [refreshPlayer, refreshQueue, refreshOptions, checkReady, refreshHistory]);

  useEffect(() => {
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
      }, 30);
    };
    const events = [
      'tracklist_changed', 'playback_state_changed', 'track_playback_started', 'track_playback_ended',
      'track_playback_paused', 'track_playback_resumed', 'seeked', 'volume_changed', 'mute_changed', 'options_changed'
    ];
    events.forEach(name => source.addEventListener(name, refreshSoon));
    source.addEventListener('history_changed', refreshHistory);
    return () => {
      clearTimeout(timer);
      source.removeEventListener('history_changed', refreshHistory);
      source.close();
    };
  }, [refreshPlayer, refreshQueue, refreshOptions, checkReady, refreshHistory]);

  const runPlayerAction = useCallback(async (path, body) => {
    try {
      await api(path, body === undefined ? { method: 'POST' } : { method: 'POST', body });
      await Promise.all([refreshPlayer(), refreshQueue()]);
    } catch (err) {
      notify(err?.message || 'Thao tác trình phát thất bại.', 'error');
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
      notify(err?.message || 'Không thể tua bài hát.', 'error');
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
        notify(err?.message || 'Không thể đổi âm lượng.', 'error');
        refreshPlayer();
      }
    }, 180);
  }, [notify, refreshPlayer]);

  const handleQueuePlay = useCallback(async tlid => {
    try {
      const item = queue.find(entry => entry.tlid === tlid)?.track;
      if (item?.uri) {
        setPlayer(prev => ({ ...prev, state: 'playing', positionMs: 0, track: item }));
      }
      await api('/player/play', { method: 'POST', body: { tlid } });
      await Promise.all([refreshPlayer(), refreshQueue()]);
    } catch (err) {
      notify(err?.message || 'Không thể phát bài này.', 'error');
      refreshPlayer();
    }
  }, [queue, notify, refreshPlayer, refreshQueue]);

  const handleRemove = useCallback(async tlid => {
    try {
      await api(`/queue/${tlid}`, { method: 'DELETE' });
      await Promise.all([refreshQueue(), refreshPlayer()]);
    } catch (err) {
      notify(err?.message || 'Không thể xoá bài khỏi hàng đợi.', 'error');
    }
  }, [notify, refreshQueue, refreshPlayer]);

  const handleClear = useCallback(async () => {
    if (!queue.length) return;
    try {
      await api('/queue', { method: 'DELETE' });
      await Promise.all([refreshQueue(), refreshPlayer()]);
      notify('Đã xoá toàn bộ hàng đợi.', 'info');
    } catch (err) {
      notify(err?.message || 'Không thể xoá hàng đợi.', 'error');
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
      notify(err?.message || 'Không thể đổi tuỳ chọn phát.', 'error');
    }
  }, [options, refreshOptions, notify]);

  const handlePlayNow = useCallback(async (uri, meta) => {
    const previousUri = player?.track?.uri;
    if (meta) {
      const title = meta.title || meta.name || 'Đang phát';
      const durationSeconds = Number.isFinite(meta.durationSeconds)
        ? meta.durationSeconds
        : (Number.isFinite(meta.length) ? meta.length / 1000 : null);
      const uriValue = String(uri || '');
      const inferredSource = uriValue.startsWith('soundcloud:track:')
        ? 'soundcloud'
        : (uriValue.startsWith('local:track:') ? 'local' : 'youtube');
      setPlayer(prev => ({
        ...prev,
        state: 'playing',
        positionMs: 0,
        track: {
          uri,
          name: title,
          artists: Array.isArray(meta.artists) ? meta.artists : [],
          album: meta.album?.name || meta.album || null,
          length: durationSeconds !== null ? Math.round(durationSeconds * 1000) : null,
          durationSeconds: Number.isFinite(durationSeconds) ? durationSeconds : null,
          thumbnail: meta.thumbnail || meta.album?.images?.[0]?.uri || null,
          source: meta.source || inferredSource,
          isLive: Boolean(meta.isLive),
          isPlaylist: Boolean(meta.isPlaylist)
        }
      }));
    }
    try {
      const added = await api('/player/play', { method: 'POST', body: { uri } });
      await Promise.all([refreshQueue(), refreshPlayer()]);
      notify('Đang phát bài hát trên loa server.', 'success');
      return added;
    } catch (err) {
      if (previousUri !== uri || meta) refreshPlayer();
      throw err;
    }
  }, [player?.track?.uri, refreshQueue, refreshPlayer, notify]);

  const handlePlayPlaylist = useCallback(async item => {
    if (!item?.playlistId || !item?.id) throw new Error('Playlist không hợp lệ.');
    const uri = youtubeVideoUri(item);
    const durationSeconds = Number.isFinite(item.durationSeconds)
      ? item.durationSeconds
      : (Number.isFinite(item.length) ? item.length / 1000 : null);
    setPlayer(prev => ({
      ...prev,
      state: 'playing',
      positionMs: 0,
      track: {
        uri,
        name: item.title || 'Đang phát playlist',
        artists: Array.isArray(item.artists) ? item.artists : [],
        album: item.album?.name || item.album || null,
        length: durationSeconds !== null ? Math.round(durationSeconds * 1000) : null,
        durationSeconds: Number.isFinite(durationSeconds) ? durationSeconds : null,
        thumbnail: item.thumbnail || null,
        source: 'youtube',
        isPlaylist: true,
        playlistId: item.playlistId
      }
    }));
    try {
      const data = await api('/player/play-playlist', {
        method: 'POST',
        body: {
          playlistId: item.playlistId,
          videoId: item.id,
          ...(item.playlistParams ? { params: item.playlistParams } : {}),
          title: item.title || 'YouTube'
        }
      });
      await Promise.all([refreshQueue(), refreshPlayer()]);
      const count = Number.isFinite(data?.count) ? data.count : (Array.isArray(data?.items) ? data.items.length : 0);
      notify(
        data?.fallback
          ? 'Đã phát bài hát đầu tiên (playlist không khả dụng).'
          : `Đang phát playlist · ${count || 'nhiều'} bài.`,
        'success'
      );
      return data;
    } catch (err) {
      refreshPlayer();
      throw err;
    }
  }, [refreshQueue, refreshPlayer, notify]);

  const handlePlayUrl = useCallback(async rawUrl => {
    const url = String(rawUrl ?? '').trim();
    if (!url) throw new Error('Dán link YouTube hoặc SoundCloud hợp lệ.');
    const data = await api('/player/play-url', { method: 'POST', body: { url } });
    const first = data?.first || (Array.isArray(data?.items) ? data.items[0] : null);
    if (first) {
      const firstUri = first.uri || youtubeVideoUri(first);
      const durationSeconds = Number.isFinite(first.durationSeconds)
        ? first.durationSeconds
        : (Number.isFinite(first.length) ? first.length / 1000 : null);
      const source = first.source
        || (String(firstUri).startsWith('soundcloud:track:') ? 'soundcloud' : 'youtube');
      setPlayer(prev => ({
        ...prev,
        state: 'playing',
        positionMs: 0,
        track: {
          uri: firstUri,
          name: first.title || first.name || 'Đang phát',
          artists: Array.isArray(first.artists) ? first.artists : [],
          album: first.album?.name || first.album || null,
          length: durationSeconds !== null ? Math.round(durationSeconds * 1000) : null,
          durationSeconds: Number.isFinite(durationSeconds) ? durationSeconds : null,
          thumbnail: first.thumbnail || null,
          source,
          isLive: Boolean(first.isLive),
          isPlaylist: Boolean(first.isPlaylist)
        }
      }));
    }
    await Promise.all([refreshQueue(), refreshPlayer()]);
    const count = Number.isFinite(data?.count) ? data.count : 1;
    if (data?.kind === 'playlist') {
      notify(`Đang phát playlist từ URL · ${count} bài.`, 'success');
    } else if (data?.kind === 'soundcloud') {
      notify(`Đang phát từ URL SoundCloud: ${first?.title || 'bài hát'}.`, 'success');
    } else {
      notify(`Đang phát từ URL: ${first?.title || 'video YouTube'}.`, 'success');
    }
    return data;
  }, [refreshQueue, refreshPlayer, notify]);

  const handleAddToQueue = useCallback(async uri => {
    await api('/queue', { method: 'POST', body: { uri } });
    await refreshQueue();
    notify('Đã thêm bài vào hàng đợi.', 'success');
  }, [refreshQueue, notify]);

  const handlePlayHistoryItem = useCallback(async item => {
    if (!item?.uri) return;
    try {
      await handlePlayNow(item.uri, item);
      refreshHistory();
    } catch (err) {
      notify(err?.message || 'Không thể phát lại bài này.', 'error');
    }
  }, [handlePlayNow, refreshHistory, notify]);

  const clearPlayedHistory = useCallback(async () => {
    try {
      const data = await api('/history/played', { method: 'DELETE' });
      applyHistory(data);
      notify('Đã xoá lịch sử đã nghe.', 'info');
    } catch (err) {
      notify(err?.message || 'Không thể xoá lịch sử đã nghe.', 'error');
    }
  }, [applyHistory, notify]);

  const clearSearchHistory = useCallback(async () => {
    try {
      const data = await api('/history/search', { method: 'DELETE' });
      applyHistory(data);
      notify('Đã xoá lịch sử tìm kiếm.', 'info');
    } catch (err) {
      notify(err?.message || 'Không thể xoá lịch sử tìm kiếm.', 'error');
    }
  }, [applyHistory, notify]);

  useEffect(() => {
    if (!player?.track?.uri) return undefined;
    const timer = setTimeout(() => { refreshHistory(); }, 350);
    return () => clearTimeout(timer);
  }, [player?.track?.uri, refreshHistory]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <IconLogo size={40} className="brand-logo" />
          <div className="brand-text">
            <h1>Pao Music</h1>
            <span>Tìm kiếm YouTube &amp; phát nhạc qua loa server</span>
          </div>
        </div>
        <HeaderSearch onSearch={handleHeaderSearch} searchHistory={history.searches} />
        <div className="topbar-right">
          <span className={`status-pill status-pill--${mopidy.status}`} title={mopidy.status === 'online' ? 'Kết nối Mopidy thành công' : 'Không kết nối được Mopidy'}>
            <i className="status-dot" />
            Mopidy {mopidy.status === 'online' ? (mopidy.version ? mopidy.version.replace(/^Mopidy\s*/i, '') : 'online') : (mopidy.status === 'checking' ? 'đang kiểm tra…' : 'offline')}
          </span>
          {!isStandalone && (
            <button
              type="button"
              className="btn btn-ghost install-button"
              onClick={handleInstallClick}
              title="Cài Pao Music thành ứng dụng"
              aria-label="Cài Pao Music thành ứng dụng"
            >
              <IconDownload size={17} />
              <span className="install-label">Cài ứng dụng</span>
            </button>
          )}
        </div>
      </header>

      <div className="app-layout">
        <aside className="sidebar">
          <nav className="nav-tabs" aria-label="Điều hướng chính">
            <button
              type="button"
              className={`nav-item ${view === 'recommend' ? 'nav-item--active' : ''}`}
              onClick={() => goToView('recommend')}
              aria-current={view === 'recommend' ? 'page' : undefined}
            >
              <span className="nav-icon"><IconSpark size={20} /></span>
              <span className="nav-copy">
                <strong>Đề xuất</strong>
                <small>Xu hướng YouTube Music</small>
              </span>
            </button>
            <button
              type="button"
              className={`nav-item ${view === 'search' ? 'nav-item--active' : ''}`}
              onClick={() => goToView('search')}
              aria-current={view === 'search' ? 'page' : undefined}
            >
              <span className="nav-icon"><IconYoutube size={20} /></span>
              <span className="nav-copy">
                <strong>Khám phá</strong>
                <small>Tìm nhạc YouTube Music</small>
              </span>
            </button>
            <button
              type="button"
              className={`nav-item ${view === 'local' ? 'nav-item--active' : ''}`}
              onClick={() => goToView('local')}
              aria-current={view === 'local' ? 'page' : undefined}
            >
              <span className="nav-icon"><IconDisc size={20} /></span>
              <span className="nav-copy">
                <strong><span className="nav-long">Thư viện local</span><span className="nav-short">Thư viện</span></strong>
                <small>Phát qua loa server</small>
              </span>
            </button>
            <button
              type="button"
              className={`nav-item nav-item--queue ${view === 'queue' ? 'nav-item--active' : ''}`}
              onClick={() => goToView('queue')}
              aria-current={view === 'queue' ? 'page' : undefined}
            >
              <span className="nav-icon"><IconQueue size={20} /></span>
              <span className="nav-copy">
                <strong className="nav-title-row">
                  Hàng đợi
                  {queue.length > 0 && <span className="nav-badge">{queue.length}</span>}
                </strong>
                <small>Xem &amp; điều khiển</small>
              </span>
            </button>
          </nav>

          <div className="sidebar-queue">
            <QueuePanel
              queue={queue}
              player={player}
              options={options}
              onPlay={handleQueuePlay}
              onRemove={handleRemove}
              onClear={handleClear}
              onToggleOption={handleToggleOption}
            />
          </div>

          <SidebarHistory
            history={history}
            onPlayPlayed={handlePlayHistoryItem}
            onSearch={handleHeaderSearch}
            onClearPlayed={clearPlayedHistory}
            onClearSearch={clearSearchHistory}
          />
        </aside>

        <main className="main-content">
          {detailTrack ? (
            <TrackDetail
              track={detailTrack}
              player={player}
              queue={queue}
              onBack={() => setDetailTrack(null)}
              onPlayNow={handlePlayNow}
              onAddToQueue={handleAddToQueue}
              onPlayPlaylist={handlePlayPlaylist}
              onSeek={handleSeek}
              notify={notify}
            />
          ) : (
            <>
              {view === 'recommend' && <RecommendationsPage notify={notify} onPlayNow={handlePlayNow} onAddToQueue={handleAddToQueue} onPlayPlaylist={handlePlayPlaylist} onOpenDetail={openTrackDetail} />}
              {view === 'search' && <SearchPage notify={notify} onPlayNow={handlePlayNow} onAddToQueue={handleAddToQueue} onPlayUrl={handlePlayUrl} searchRequest={searchRequest} onSearched={refreshHistory} onOpenDetail={openTrackDetail} />}
              {view === 'local' && <LocalLibrary notify={notify} onPlayNow={handlePlayNow} onAddToQueue={handleAddToQueue} onOpenDetail={openTrackDetail} />}
              {view === 'queue' && (
                <div className="mobile-queue-view">
                  <QueuePanel
                    queue={queue}
                    player={player}
                    options={options}
                    onPlay={handleQueuePlay}
                    onRemove={handleRemove}
                    onClear={handleClear}
                    onToggleOption={handleToggleOption}
                    titleId="queue-title-mobile"
                  />
                </div>
              )}
            </>
          )}
        </main>
      </div>

      <PlayerBar
        player={player}
        onPlayPause={handlePlayPause}
        onStop={handleStop}
        onNext={handleNext}
        onPrev={handlePrev}
        onSeek={handleSeek}
        onVolume={handleVolume}
        onOpenTrackDetail={openCurrentTrackDetail}
      />

      {showInstallHelp && (
        <InstallHelp
          onClose={() => setShowInstallHelp(false)}
          canInstall={Boolean(installPrompt)}
          onInstall={handleInstallClick}
        />
      )}

      {toast && (
        <div className={`toast toast--${toast.tone}`} role="status" key={toast.id}>
          {toast.tone === 'success' ? <IconCheck size={17} /> : <IconClose size={17} />}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
