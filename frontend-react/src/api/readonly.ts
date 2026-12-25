// Spring Boot 패키징 작업에서만 쓰기를 허용한다. 로컬 개발·비교 빌드는 계속 조회 전용이다.
export const SPRING_BUILD = import.meta.env.PROD && import.meta.env.MODE === 'spring';

/** 서버(ReadOnlyRequestFilter)와 같은 허용 목록. 여기에 없는 변경 요청은 네트워크로 보내지 않는다. */
export const READ_ONLY_CODE = 'LOCAL_READ_ONLY';
export const READ_ONLY_MESSAGE = '운영 데이터 조회 전용 환경입니다. 저장하거나 전송하지 않았습니다.';

const READ_POSTS = new Set([
  '/api/auth/login',
  '/api/auth/logout',
  '/api/programs/callingAssign/export/manpik',
  '/api/programs/daily/workbook/context',
  '/api/programs/daily/export/clean.xlsx',
  '/api/programs/daily/export/conversion.xlsx',
]);

export function isAllowedRequest(method: string, url: string): boolean {
  if (method === 'GET' || method === 'HEAD') return true;
  const path = new URL(url, 'http://local').pathname;
  return method === 'POST' && READ_POSTS.has(path);
}
