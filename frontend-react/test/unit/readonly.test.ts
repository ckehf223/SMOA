import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../src/api/client';
import { isAllowedRequest, READ_ONLY_CODE } from '../../src/api/readonly';

afterEach(() => vi.unstubAllGlobals());

describe('조회 전용 차단', () => {
  it('조회와 파일을 만들기만 하는 요청만 보낸다', () => {
    expect(isAllowedRequest('GET', '/api/programs/people/page?x=1')).toBe(true);
    expect(isAllowedRequest('POST', '/api/programs/callingAssign/export/manpik?x=1')).toBe(true);
    for (const [method, url] of [['POST', '/api/programs/people/items'], ['PUT', '/api/programs/goals/data/items/1'], ['PATCH', '/api/programs/people/items/1'],
      ['DELETE', '/api/programs/people/items/1'], ['PUT', '/api/auth/login'], ['POST', '/api/auth/login/../../programs/people/items'], ['POST', '/api/auth/password']]) expect(isAllowedRequest(method, url)).toBe(false);
  });
  it('막힌 요청은 네트워크로 나가지 않고 오류로 끝난다', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) await expect(api.write(method, '/api/programs/people/items/1', {})).rejects.toMatchObject({ code: READ_ONLY_CODE });
    await expect(api.files('/api/programs/people/import', new FormData() as never)).rejects.toMatchObject({ code: READ_ONLY_CODE });
    expect(fetch).not.toHaveBeenCalled();
  });
});
