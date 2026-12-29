import { SPRING_BUILD, isAllowedRequest, READ_ONLY_CODE, READ_ONLY_MESSAGE } from './readonly';
import { recordSave } from './reportChanges';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

interface RequestOptions { signal?: AbortSignal; accept?: string }
let csrf: { header: string; token: string } | null = null;

async function refreshCsrf() {
  const response = await fetch('/api/auth/csrf', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
  if (!response.ok) throw await parseError(response);
  const body = await response.json();
  csrf = { header: body.headerName, token: body.token };
  return csrf;
}

async function parseError(response: Response) {
  let code = '', message = '요청을 처리하지 못했습니다.';
  try {
    const body = await response.json();
    code = body.code || '';
    message = body.message || message;
  } catch { /* 본문 없음 */ }
  return new ApiError(response.status, code, message);
}

// 변경 요청의 응답이 오기 전에 다른 업무 화면이 열리지 않도록 셸에 진행 상태를 알린다.
let pending = 0;
export const hasPendingSubmission = () => pending > 0;

async function send(method: string, url: string, body?: unknown, options: RequestOptions = {}): Promise<Response> {
  if (method === 'GET') return request(method, url, body, options);
  pending++;
  try {
    const response = await request(method, url, body, options);
    recordSave(url);
    return response;
  }
  finally { pending--; }
}

async function request(method: string, url: string, body: unknown, options: RequestOptions): Promise<Response> {
  if (!url.startsWith('/api/')) throw new Error('잘못된 API 경로입니다.');
  if (!SPRING_BUILD && !isAllowedRequest(method, url)) throw new ApiError(403, READ_ONLY_CODE, READ_ONLY_MESSAGE);
  const headers: Record<string, string> = { Accept: options.accept || 'application/json' };
  const init: RequestInit = { method, credentials: 'same-origin', headers, signal: options.signal };
  if (method !== 'GET') {
    const token = csrf ?? await refreshCsrf();
    headers[token.header] = token.token;
    if (body instanceof FormData) init.body = body;
    else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
  }
  const response = await fetch(url, init);
  if (!response.ok) {
    const error = await parseError(response);
    if (response.status === 401) window.dispatchEvent(new Event('smoa:unauthorized'));
    if (error.code === 'PASSWORD_CHANGE_REQUIRED') window.dispatchEvent(new Event('smoa:password-change-required'));
    if (response.status === 403 && method !== 'GET') csrf = null;
    throw error;
  }
  return response;
}

async function json<T>(response: Response): Promise<T> {
  const text = response.status === 204 ? '' : await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

export const api = {
  // 즐겨찾기 저장은 업무 양식의 제출과 독립적이므로 탭 이동을 막지 않는다.
  setMenuFavorite: async (key: string, selected: boolean) =>
    json<string[]>(await request('POST', '/api/auth/menu-favorites', { key, selected }, {})),
  get: async <T>(url: string, options?: RequestOptions) => json<T>(await send('GET', url, undefined, options)),
  post: async <T>(url: string, body: unknown = {}, options?: RequestOptions) => json<T>(await send('POST', url, body, options)),
  /** Spring 배포본은 세션과 CSRF 토큰으로 저장하고 로컬 비교 환경은 전송 전에 차단한다. */
  write: async <T = unknown>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, body?: unknown) => json<T>(await send(method, url, body)),
  /** 두 파일을 한 번에 받는 응답. */
  files: async (url: string, body: FormData) => (await send('POST', url, body, { accept: 'multipart/form-data, application/json;q=0.9' })).formData(),
  async download(url: string, filename: string, body?: unknown) {
    const blob = await (await send(body === undefined ? 'GET' : 'POST', url, body, { accept: '*/*' })).blob();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  },
};

export async function login(username: string, password: string, otp?: string) {
  const token = await refreshCsrf();
  const form = new URLSearchParams({ username, password });
  if (otp !== undefined) form.set('otp', otp);
  const response = await fetch('/api/auth/login', {
    method: 'POST', credentials: 'same-origin', body: form,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', [token.header]: token.token },
  });
  csrf = null;
  if (!response.ok) throw await parseError(response);
}

export async function logout() {
  try {
    const token = csrf ?? await refreshCsrf();
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { [token.header]: token.token } });
  } finally { csrf = null; }
}

export function errorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return error instanceof TypeError ? '서버에 연결하지 못했습니다.' : error instanceof Error ? error.message : '알 수 없는 오류';
  if (error.code === READ_ONLY_CODE) return error.message;
  if (error.status === 401) return '로그인이 만료되었습니다. 다시 로그인해 주세요.';
  if (error.status === 403) return '이 기능에 대한 권한이 없습니다.';
  if (error.status === 501) return '데이터 연결 준비 중입니다.';
  return error.message;
}
