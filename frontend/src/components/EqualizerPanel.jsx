import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { IconEqualizer, IconClose, IconRefresh } from '../icons.jsx';

const BAND_COUNT = 10;
const MIN_GAIN = -12;
const MAX_GAIN = 12;
const STEP = 0.5;
const FLAT = Array(BAND_COUNT).fill(0);
const BAND_LABELS = ['29', '59', '119', '237', '474', '947', '1.9k', '3.8k', '7.5k', '15k'];

const PRESETS = [
  { id: 'flat', label: 'Phẳng', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'lofi', label: 'Lofi', bands: [5, 4.5, 4, 2, 0, -1, -2, -3, -3, -2] },
  { id: 'bass', label: 'Bass Boost', bands: [8, 7, 5.5, 3.5, 1.5, 0, 0, 0, 0, 0] },
  { id: 'vocal', label: 'Vocal', bands: [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1] },
  { id: 'rock', label: 'Rock', bands: [5, 4, 2, 0, -1, 1, 3, 4, 5, 5] },
  { id: 'pop', label: 'Pop', bands: [-1, 1, 3, 4, 3, 1, -1, -1, 0, 1] },
  { id: 'treble', label: 'Treble Boost', bands: [0, 0, 0, 0, 0, 1, 3, 5, 7, 8] }
];

function sanitizeBands(value) {
  if (!Array.isArray(value) || value.length !== BAND_COUNT) return [...FLAT];
  return value.map(item => {
    const number = Number(item);
    if (!Number.isFinite(number)) return 0;
    return Math.max(MIN_GAIN, Math.min(MAX_GAIN, Math.round(number * 10) / 10));
  });
}

function formatDb(value) {
  const rounded = Math.round(value * 10) / 10;
  if (Math.abs(rounded) < 0.05) return '0';
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return rounded > 0 ? `+${text}` : text;
}

function matchPreset(bands) {
  return PRESETS.find(preset => preset.bands.every((value, index) => Math.abs(value - bands[index]) < 0.01))?.id ?? '';
}

export default function EqualizerPanel({ onClose }) {
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(false);
  const [bands, setBands] = useState(FLAT);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const bandsRef = useRef(FLAT);
  const dirtyRef = useRef(false);
  const timerRef = useRef(null);
  const seqRef = useRef(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api('/player/eq');
      const next = sanitizeBands(data?.bands);
      bandsRef.current = next;
      dirtyRef.current = false;
      setBands(next);
      setAvailable(Boolean(data?.available));
    } catch (err) {
      setError(err?.message || 'Không đọc được cấu hình equalizer.');
      setAvailable(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const pushBands = useCallback(async next => {
    const seq = ++seqRef.current;
    setSaving(true);
    try {
      const data = await api('/player/eq', { method: 'PUT', body: { bands: next } });
      if (seq !== seqRef.current) return;
      dirtyRef.current = false;
      setError('');
      setAvailable(Boolean(data?.available));
      setSaving(false);
    } catch (err) {
      if (seq !== seqRef.current) return;
      setSaving(false);
      setError(err?.message || 'Không cập nhật được equalizer.');
    }
  }, []);

  const scheduleSave = useCallback(next => {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => pushBands(next), 160);
  }, [pushBands]);

  const closePanel = useCallback(() => {
    clearTimeout(timerRef.current);
    if (dirtyRef.current) {
      const pending = bandsRef.current;
      dirtyRef.current = false;
      api('/player/eq', { method: 'PUT', body: { bands: pending } }).catch(() => {});
    }
    onCloseRef.current?.();
  }, []);

  useEffect(() => {
    const onKeyDown = event => { if (event.key === 'Escape') closePanel(); };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timerRef.current);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [closePanel]);

  function updateBand(index, value) {
    const next = bands.map((gain, i) => (i === index ? Math.round(value * 10) / 10 : gain));
    bandsRef.current = next;
    dirtyRef.current = true;
    setBands(next);
    scheduleSave(next);
  }

  function applyPreset(preset) {
    const next = [...preset.bands];
    clearTimeout(timerRef.current);
    bandsRef.current = next;
    dirtyRef.current = true;
    setBands(next);
    pushBands(next);
  }

  const activePreset = matchPreset(bands);
  const disabled = loading || !available;

  return createPortal(
    <div className="modal-backdrop eq-backdrop" role="presentation" onClick={event => { if (event.target === event.currentTarget) closePanel(); }}>
      <section className="install-sheet eq-sheet" role="dialog" aria-modal="true" aria-labelledby="eq-title">
        <button type="button" className="icon-button install-close" onClick={closePanel} aria-label="Đóng equalizer" title="Đóng">
          <IconClose size={19} />
        </button>
        <div className="install-header eq-header">
          <span className="eq-header-icon"><IconEqualizer size={24} /></span>
          <div>
            <h2 id="eq-title">Equalizer 10 băng tần</h2>
            <p>Chỉnh âm thanh trực tiếp trong pipeline GStreamer của Mopidy (ALSA), áp dụng cho cả YouTube và thư viện local.</p>
          </div>
        </div>

        <div className="eq-presets" role="group" aria-label="Bộ chỉnh âm thanh có sẵn">
          {PRESETS.map(preset => (
            <button
              key={preset.id}
              type="button"
              className={`eq-preset ${activePreset === preset.id ? 'is-active' : ''}`}
              onClick={() => applyPreset(preset)}
              disabled={disabled}
              aria-pressed={activePreset === preset.id}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="callout callout--error eq-error" role="alert">
            <span>{error}</span>
            <button type="button" className="btn btn-ghost btn-small" onClick={load} disabled={loading}>
              <IconRefresh size={14} /> Thử lại
            </button>
          </div>
        )}

        {!loading && !available && !error && (
          <div className="callout callout--error eq-error" role="alert">
            <span>Equalizer GStreamer chưa sẵn sàng trong pipeline âm thanh Mopidy. Hãy kiểm tra cấu hình <code>audio/output</code>.</span>
          </div>
        )}

        <div className={`eq-bands ${disabled ? 'is-disabled' : ''}`} role="group" aria-label="10 băng tần equalizer">
          {bands.map((gain, index) => {
            const label = BAND_LABELS[index] ?? String(index);
            const pct = ((gain - MIN_GAIN) / (MAX_GAIN - MIN_GAIN)) * 100;
            const tone = gain > 0.05 ? 'is-boosted' : gain < -0.05 ? 'is-cut' : '';
            return (
              <label className="eq-band" key={label} title={`${label} Hz: ${formatDb(gain)} dB`}>
                <span className={`eq-band-value ${tone}`}>{formatDb(gain)}</span>
                <span className="eq-slider-wrap">
                  <input
                    type="range"
                    className="range eq-range"
                    min={MIN_GAIN}
                    max={MAX_GAIN}
                    step={STEP}
                    value={gain}
                    disabled={disabled}
                    aria-label={`Băng tần ${label} Hz`}
                    aria-valuetext={`${formatDb(gain)} dB`}
                    style={{ '--pct': `${pct}%` }}
                    onChange={event => updateBand(index, Number(event.target.value))}
                  />
                </span>
                <span className="eq-band-freq">{label}</span>
              </label>
            );
          })}
        </div>

        <div className="eq-foot">
          <span className="eq-hint">Tần số từ 29 Hz đến 15 kHz · dải chỉnh ±12 dB</span>
          <span className={`eq-save-state ${error ? 'is-error' : saving ? 'is-saving' : ''}`} role="status">
            {loading ? 'Đang tải…' : saving ? 'Đang áp dụng…' : error ? 'Chưa đồng bộ' : available ? 'Đã đồng bộ' : 'Chưa sẵn sàng'}
          </span>
        </div>

        <p className="auth-note">
          Cài đặt được lưu trên server và tự khôi phục sau khi khởi động lại Mopidy. Không cần thêm engine phát nhạc — EQ chạy ngay trong pipeline GStreamer hiện có.
        </p>
      </section>
    </div>,
    document.body
  );
}
