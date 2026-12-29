import { useCallback } from 'react';
import { useMenuNavigate } from '../lib/menuRouter';
import { queryString, type Values } from '../lib/query';

/** 다른 업무 메뉴로 이동한다. 조회 조건은 브라우저 방문 기록에 보관한다. */
export function useNavigateProgram() {
  const navigate = useMenuNavigate();
  return useCallback((programId: string, query: string | Values | URLSearchParams = '') => {
    const text = query instanceof URLSearchParams ? (query.size ? '?' + query : '')
      : typeof query === 'string' ? (query ? '?' + query.replace(/^\?/, '') : '') : queryString(query);
    void navigate('/' + programId + text);
  }, [navigate]);
}
