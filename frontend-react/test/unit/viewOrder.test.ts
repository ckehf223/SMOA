import { describe, expect, it } from 'vitest';
import { moveView, orderedViews } from '../../src/pages/calling/sheet/viewOrder';

describe('노션형 콜링 보기 순서', () => {
  const a = { key: 'all', label: '콜링시트' }, b = { key: 'new', label: '신규건' };
  const c = { key: 'custom-a', label: '신규건', columnLayout: ['targetName'], saved: { member: null } };
  it('동일 이름도 키로 구분하고 필터와 열은 원래 보기에 남긴다', () => {
    const views = [a,b,c], keys = views.map(v => v.key);
    const first = moveView(keys,c.key,0), middle = moveView(first,c.key,1);
    expect(orderedViews(views,first)).toEqual([c,a,b]);
    expect(orderedViews(views,middle)[1]).toBe(c);
    expect(moveView(middle,c.key,2)).toEqual(keys);
    expect(keys).toEqual(['all','new','custom-a']);
    expect(moveView(keys,c.key,3)).toBe(keys);
    expect(moveView(keys,'deleted',0)).toBe(keys);
  });
  it('삭제·중복된 키를 건너뛰고 새 보기는 뒤에 붙이고 기본 순서를 복원한다', () => {
    const d = { key: 'custom-b', label: '새 저장 보기' };
    expect(orderedViews([a,b,c,d],['custom-removed','custom-a','all','all'])).toEqual([c,a,b,d]);
    expect(orderedViews([a,b,c,d],[])).toEqual([a,b,c,d]);
  });
});
