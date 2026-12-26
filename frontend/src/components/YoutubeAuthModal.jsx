import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconLogo, IconClose, IconExternal, IconCopy, IconCheck } from '../icons.jsx';

export default function YoutubeAuthModal({ pending, error, onClose }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
    const onKeyDown = event => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, pending?.userCode]);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(pending.userCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* user can select code manually */
    }
  }

  return createPortal(
    <div className="modal-backdrop" role="presentation" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="install-sheet auth-sheet" role="dialog" aria-modal="true" aria-labelledby="auth-title">
        <button type="button" className="icon-button install-close" onClick={onClose} aria-label="Đóng" title="Đóng">
          <IconClose size={19} />
        </button>
        <div className="install-header">
          <IconLogo size={48} />
          <div>
            <h2 id="auth-title">Kết nối Gmail để cá nhân hoá đề xuất</h2>
            <p>Đăng nhập tài khoản Google để lấy trang chủ và gợi ý YouTube Music của riêng bạn.</p>
          </div>
        </div>

        <div className="auth-code-label">Mã đăng nhập của bạn</div>
        <div className="auth-device-row">
          <code className="device-code" aria-label="Mã đăng nhập Google">{pending.userCode}</code>
          <button type="button" className="btn btn-secondary auth-copy" onClick={copyCode}>
            {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
            {copied ? 'Đã chép' : 'Sao chép mã'}
          </button>
        </div>

        <a
          className="btn btn-primary btn-lg auth-open-link"
          href={pending.verificationUrl || 'https://www.google.com/device'}
          target="_blank"
          rel="noopener noreferrer"
        >
          <IconExternal size={17} /> Mở trang đăng nhập Google
        </a>

        <div className="auth-waiting" role="status">
          <span className="spinner" />
          <span>Đang chờ xác nhận trên Google… Trang này sẽ tự cập nhật sau khi bạn đăng nhập và cho phép.</span>
        </div>

        {error && <div className="callout callout--error" role="alert">{error}</div>}

        <div className="auth-steps">
          <p><strong>1.</strong> Bấm nút trên hoặc mở <code>google.com/device</code>.</p>
          <p><strong>2.</strong> Đăng nhập Gmail và nhập mã <strong>{pending.userCode}</strong>.</p>
          <p><strong>3.</strong> Cho phép quyền truy cập; quay lại đây, đề xuất cá nhân sẽ tự tải.</p>
        </div>

        <p className="auth-note">
          Không lưu mật khẩu Gmail. Token đăng nhập được lưu trong volume Docker trên server, không gửi xuống trình duyệt.
          Bạn có thể ngắt kết nối bất cứ lúc nào.
        </p>
      </section>
    </div>,
    document.body
  );
}
