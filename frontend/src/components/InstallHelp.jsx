import { useEffect } from 'react';
import { IconLogo, IconClose, IconDownload, IconShare, IconMore, IconSpark } from '../icons.jsx';

export default function InstallHelp({ onClose, onInstall, canInstall }) {
  useEffect(() => {
    const onKeyDown = event => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="modal-backdrop" role="presentation" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="install-sheet" role="dialog" aria-modal="true" aria-labelledby="install-title">
        <button type="button" className="icon-button install-close" onClick={onClose} aria-label="Đóng" title="Đóng">
          <IconClose size={19} />
        </button>
        <div className="install-header">
          <IconLogo size={52} />
          <div>
            <h2 id="install-title">Cài Music Core thành ứng dụng</h2>
            <p>Mở nhanh từ màn hình chính, giao diện toàn màn hình như app.</p>
          </div>
        </div>

        {canInstall && (
          <button type="button" className="btn btn-primary btn-lg install-now" onClick={onInstall}>
            <IconDownload size={18} /> Cài đặt ngay
          </button>
        )}

        <div className="install-steps">
          <div className="install-step">
            <div className="install-step-icon"><IconShare size={19} /></div>
            <div>
              <strong>iPhone / iPad (Safari)</strong>
              <p>Bấm nút <strong>Chia sẻ</strong> (biểu tượng ô vuông có mũi tên) → <strong>Thêm vào Màn hình chính</strong> → <strong>Thêm</strong>.</p>
            </div>
          </div>
          <div className="install-step">
            <div className="install-step-icon"><IconMore size={19} /></div>
            <div>
              <strong>Android (Chrome)</strong>
              <p>Bấm menu <strong>⋮</strong> ở góc phải → <strong>Thêm vào màn hình chính</strong> hoặc <strong>Cài đặt ứng dụng</strong>.</p>
            </div>
          </div>
          <div className="install-step">
            <div className="install-step-icon"><IconDownload size={19} /></div>
            <div>
              <strong>Máy tính (Chrome / Edge)</strong>
              <p>Bấm biểu tượng cài đặt trên thanh địa chỉ hoặc menu trình duyệt → <strong>Cài đặt Music Core</strong>.</p>
            </div>
          </div>
        </div>

        <div className="install-tips">
          <p><IconSpark size={15} /> <strong>Lối tắt:</strong> sau khi thêm, nhấn giữ icon Music Core trên màn hình chính để mở nhanh <strong>Đề xuất</strong>, <strong>Khám phá</strong>, <strong>Thư viện</strong> hoặc <strong>Hàng đợi</strong>.</p>
          <p>Muốn nghe nhạc? Mở app, tìm bài và bấm <strong>Phát ngay</strong> — âm thanh phát ra loa gắn với server.</p>
        </div>
      </section>
    </div>
  );
}
