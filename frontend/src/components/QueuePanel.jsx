import { formatMs, trackArtists, trackTitle } from '../utils';
import { IconQueue, IconTrash, IconPlay, IconMusic, IconRepeat, IconShuffle } from '../icons';

const OPTIONS = [
  { key: 'repeat', label: 'Lặp lại', icon: IconRepeat, title: 'Lặp lại hàng đợi' },
  { key: 'random', label: 'Ngẫu nhiên', icon: IconShuffle, title: 'Phát ngẫu nhiên' },
  { key: 'consume', label: 'Tự xoá', icon: IconQueue, title: 'Tự xoá bài đã phát khỏi hàng đợi' }
];

export default function QueuePanel({ queue, player, options, onPlay, onRemove, onClear, onToggleOption, titleId = 'queue-title' }) {
  const currentUri = player?.track?.uri;
  const playing = player?.state === 'playing';

  return (
    <section className="queue-panel" aria-labelledby={titleId}>
      <div className="panel-header">
        <div className="panel-title">
          <span className="panel-icon"><IconQueue size={18} /></span>
          <div>
            <h2 id={titleId}>Hàng đợi</h2>
            <p>{queue.length > 0 ? `${queue.length} bài trong hàng đợi` : 'Chưa có bài nào'}</p>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-small"
          onClick={onClear}
          disabled={queue.length === 0}
          title="Xoá toàn bộ hàng đợi"
        >
          <IconTrash size={15} /> Xoá hết
        </button>
      </div>

      <div className="queue-options" role="group" aria-label="Tuỳ chọn phát">
        {OPTIONS.map(({ key, label, icon: OptionIcon, title }) => (
          <button
            key={key}
            type="button"
            className={`option-chip ${options[key] ? 'option-chip--active' : ''}`}
            onClick={() => onToggleOption(key)}
            aria-pressed={Boolean(options[key])}
            title={title}
          >
            <OptionIcon size={14} />
            {label}
          </button>
        ))}
      </div>

      {queue.length === 0 ? (
        <div className="queue-empty">
          <div className="queue-empty-icon"><IconMusic size={26} /></div>
          <h3>Hàng đợi trống</h3>
          <p>Thêm bài từ tab <strong>Khám phá</strong> hoặc <strong>Thư viện local</strong> để phát qua loa server. Hoặc bấm <strong>Phát ngay</strong> để đưa bài vào hàng đợi và phát luôn.</p>
        </div>
      ) : (
        <ol className="queue-list">
          {queue.map((item, index) => {
            const track = item.track || {};
            const isCurrent = currentUri && track.uri === currentUri;
            return (
              <li key={item.tlid ?? index} className={`queue-item ${isCurrent ? 'queue-item--current' : ''}`}>
                <button
                  type="button"
                  className="queue-item-main"
                  onClick={() => onPlay(item.tlid)}
                  title={`Phát ${trackTitle(track)}`}
                >
                  <span className="queue-index" aria-hidden="true">
                    {isCurrent
                      ? <span className={`eq-bars ${playing ? 'is-playing' : ''}`}><i /><i /><i /></span>
                      : <IconPlay size={14} />}
                  </span>
                  <span className="queue-info">
                    <span className="queue-name">{trackTitle(track)}</span>
                    <span className="queue-artist">{trackArtists(track)}</span>
                  </span>
                  <span className="queue-duration">{formatMs(track.length)}</span>
                </button>
                <button
                  type="button"
                  className="icon-button queue-remove"
                  onClick={() => onRemove(item.tlid)}
                  aria-label={`Xoá ${trackTitle(track)} khỏi hàng đợi`}
                  title="Xoá khỏi hàng đợi"
                >
                  <IconTrash size={15} />
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
