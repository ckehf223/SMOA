import { useCallback } from 'react';
import { createBrowserRouter, Link, useNavigate, type LinkProps, type NavigateOptions, type RouteObject, type To } from 'react-router';
import { SPRING_BUILD } from '../api/readonly';

// 운영 웹은 메뉴와 조회 조건을 각 방문 기록에만 보관한다. 로컬 비교용 경로는 유지한다.
const mask = SPRING_BUILD ? '/' : undefined;

export function MenuLink(props: LinkProps) {
  return <Link {...props} mask={mask} />;
}

export function useMenuNavigate() {
  const navigate = useNavigate();
  return useCallback((to: To, options?: NavigateOptions) => navigate(to, { ...options, mask }), [navigate]);
}

const legacyAddress = () => /^#\/([A-Za-z0-9][A-Za-z0-9_-]{0,63})(\?.*)?$/.exec(location.hash);

export function createMenuRouter(routes: RouteObject[]) {
  if (!SPRING_BUILD) {
    const old = legacyAddress();
    if (old) history.replaceState(null, '', '/' + old[1] + (old[2] ?? ''));
    return createBrowserRouter(routes);
  }

  // 이전 #/메뉴 링크는 라우터가 읽기 전에 같은 방문의 mask 형식으로 바꾼다.
  // 해시를 직접 입력한 방문에는 idx가 없으므로 뒤로 가기 차단에 필요한 순번을 이어 준다.
  let index = history.state?.idx ?? 0;
  function normalize(direct: boolean) {
    const old = legacyAddress();
    if (old) {
      const masked = { pathname: '/' + old[1], search: old[2] ?? '', hash: '' };
      history.replaceState({ idx: history.state?.idx ?? (direct ? index + 1 : index), masked }, '', '/');
    } else if (location.pathname !== '/' || location.search || location.hash) {
      history.replaceState(history.state, '', '/');
    }
  }
  normalize(false);
  window.addEventListener('popstate', () => normalize(true));
  const router = createBrowserRouter(routes);
  router.subscribe(() => { index = history.state?.idx ?? index; });
  return router;
}
