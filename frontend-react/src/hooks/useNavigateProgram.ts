import { useCallback } from 'react';
import { useNavigate } from 'react-router';
import { queryString, type Values } from '../lib/query';

/** 다른 업무 메뉴로 이동한다. 조회 조건은 주소에 남아 뒤로 가기로 돌아올 수 있다. */
export function useNavigateProgram() {
  const navigate = useNavigate();
  return useCallback((programId: string, query: string | Values | URLSearchParams = '') => {
    const text = query instanceof URLSearchParams ? (query.size ? '?' + query : '')
      : typeof query === 'string' ? (query ? '?' + query.replace(/^\?/, '') : '') : queryString(query);
    void navigate('/' + programId + text);
  }, [navigate]);
}
