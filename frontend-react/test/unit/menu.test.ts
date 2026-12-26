import { describe, expect, it } from 'vitest';
import { favoriteMenus, isProgram, menuKey, visibleMenuTree } from '../../src/lib/menu';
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
  it('메뉴와 폴더를 초성·띄어쓰기·부분 일치로 찾고, 관련 없는 경로를 숨긴다', () => {
    expect(keys(tree('ㅈㄷㅇㅂ'))).toEqual(['group:기록', 'group:기록 / 일보', 'daily']);
    expect(keys(tree('기록 / 일보'))).toEqual(['group:기록', 'group:기록 / 일보', 'daily', 'weekly']);
    expect(keys(tree('주 간'))).toEqual(['group:기록', 'group:기록 / 일보', 'weekly', 'group:현황', 'stats']);
    expect(tree('해당없음')).toEqual([]);
    expect(keys(tree(' '))).not.toContain('group:빈 폴더');
  });
  it('저장 순서를 유지하며 현재 허용된 항목만 즐겨찾기에 한 번씩 표시한다', () => {
    const saved = ['stats', 'home', 'stats', 'group:기록 / 일보', 'admin', 'group:빈 폴더'];
    expect(keys(favoriteMenus(tree(''), saved))).toEqual(['stats', 'home', 'group:기록 / 일보', 'daily', 'weekly']);
    expect(keys(favoriteMenus(visibleMenuTree(menus.slice(0, 2), [], ''), saved))).toEqual(['home', 'group:기록 / 일보', 'daily']);
  });
});
