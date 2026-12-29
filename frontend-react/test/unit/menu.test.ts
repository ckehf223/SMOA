import { describe, expect, it } from 'vitest';
import { favoriteMenus, isProgram, menuKey, visibleMenuTree, workspaceMenus } from '../../src/lib/menu';
import type { MenuNode } from '../../src/lib/menu';
import type { MenuItem } from '../../src/types/auth';

const menus: MenuItem[] = [
  { programId: 'home', name: '홈', group: '' },
  { programId: 'daily', name: '전도일보', group: '기록 / 일보' },
  { programId: 'weekly', name: '주간 보고', group: '기록 / 일보' },
  { programId: 'stats', name: '주간 통계', group: '현황' },
].map((item, sortOrder) => ({ ...item, sortOrder, module: '', page: '', actions: [] }));
const tree = (query: string) => visibleMenuTree(menus, [{ path: '빈 폴더', sortOrder: 0 }], query);
const keys = (nodes: MenuNode[]): string[] => nodes.flatMap(node => isProgram(node) ? node.programId : [menuKey(node), ...keys(node.children)]);

describe('사이드바 메뉴', () => {
  it('알림봇 메뉴를 설정에 통합하되 서버가 준 원본 항목과 배치 정보는 유지한다', () => {
    const settings = { ...menus[0], programId: 'settings', name: '설정' };
    const telegram = { ...menus[1], programId: 'telegramSettings', name: '텔레그램 연동' };
    const session = { admin: true, menus: [menus[0], telegram, settings] };
    const entries = workspaceMenus(session);
    expect(entries).toEqual([menus[0], settings]);
    expect(favoriteMenus(entries, ['telegramSettings', 'settings'])).toEqual([settings]);
    expect(session.menus[1].name).toBe('텔레그램 연동');
    expect(workspaceMenus({ admin: true, menus: [telegram] })).toEqual([{ ...telegram, name: '설정' }]);
    expect(workspaceMenus({ admin: false, menus: [telegram] })).toEqual([]);
    expect(workspaceMenus({ admin: false, menus: [settings] })).toEqual([settings]);
  });
  it('메뉴와 폴더를 초성·띄어쓰기·부분 일치로 찾고, 관련 없는 경로를 숨긴다', () => {
    expect(keys(tree('ㅈㄷㅇㅂ'))).toEqual(['group:기록', 'group:기록 / 일보', 'daily']);
    expect(keys(tree('기록 / 일보'))).toEqual(['group:기록', 'group:기록 / 일보', 'daily', 'weekly']);
    expect(keys(tree('주 간'))).toEqual(['group:기록', 'group:기록 / 일보', 'weekly', 'group:현황', 'stats']);
    expect(tree('해당없음')).toEqual([]);
    expect(keys(tree(' '))).not.toContain('group:빈 폴더');
  });
  it('저장한 폴더는 무시하고 현재 허용된 화면만 즐겨찾기에 한 번씩 표시한다', () => {
    const saved = ['stats', 'home', 'stats', 'group:기록 / 일보', 'admin', 'group:빈 폴더'];
    expect(keys(favoriteMenus(menus, saved))).toEqual(['stats', 'home']);
    expect(keys(favoriteMenus(menus.slice(0, 2), saved))).toEqual(['home']);
  });
});
