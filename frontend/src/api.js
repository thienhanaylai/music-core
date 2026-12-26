let unauthorizedHandler = null;

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
  return () => {
    if (unauthorizedHandler === handler) unauthorizedHandler = null;
  };
}

export class ApiError extends Error {
  constructor(message, status = 0, code = 'REQUEST_FAILED') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export async function api(path, { method = 'GET', body, signal, handleUnauthorized = true } = {}) {
  const options = {
    method,
    credentials: 'same-origin',
    signal,
    headers: {}
  };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch('/api/v1' + path, options);
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError('Không kết nối được tới máy chủ Music Core.', 0, 'NETWORK');
  }
  let data = null;
  try {
    const text = await response.text();
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (response.status === 401) {
    if (handleUnauthorized && unauthorizedHandler) unauthorizedHandler();
    const message = data?.error?.code === 'UNAUTHORIZED' && /token/i.test(data?.error?.message || '')
      ? 'API token không đúng.'
      : 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.';
    throw new ApiError(message, 401, data?.error?.code || 'UNAUTHORIZED');
  }
  if (!response.ok) {
    throw new ApiError(
      data?.error?.message || `Yêu cầu thất bại (HTTP ${response.status}).`,
      response.status,
      data?.error?.code
    );
  }
  return data;
}
