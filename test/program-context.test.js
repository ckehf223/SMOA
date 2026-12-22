import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { programContext } from '../frontend/assets/js/program-context.js';
import { homeProgramId, legacyRoute } from '../frontend/assets/js/app-route.js';
import { MODULES } from '../frontend/assets/js/modules.js';
import { menuTree } from '../frontend/assets/js/menu-layout.js';
import { createViewStateStore } from '../frontend/assets/js/view-state.js';

const sheet={programId:'callingSheet',name:'콜링시트',group:'콜링',page:'/pages/callingSheet.html',module:'callingSheet',sortOrder:115};
const notion={programId:'callingSheetNotion',name:'콜링시트(노션)',group:'콜링',page:'/pages/callingSheetNotion.html',module:'callingSheetNotion',sortOrder:116};
const readOnly={access:true,read:true,write:false,export:false};
const editable={access:true,read:true,write:true,export:true};

test('홈은 허용된 대시보드를 우선하고 없으면 첫 허용 메뉴를 사용한다', () => {
  const dashboard = { programId: 'dashboard' };
  assert.equal(homeProgramId([sheet, dashboard, notion]), 'dashboard');
  assert.equal(homeProgramId([notion, sheet]), 'callingSheetNotion');
  assert.equal(homeProgramId([]), undefined);
});

test('홈 링크는 로고와 이름을 감싸고 메뉴 접기와 닫기는 구분한다', async () => {
  const html = await readFile(new URL('../frontend/index.html', import.meta.url), 'utf8');
  const home = html.match(/<a [^>]*id="brand-home"[^>]*>[\s\S]*?<\/a>/)?.[0] ?? '';
  assert.match(home, /href="\/"/);
  assert.match(home, /aria-label="SMOA 홈"/);
  assert.match(home, /class="brand-mark"/);
  assert.match(home, /class="brand-name">SMOA/);
  assert.match(home, /class="brand-sub"/);
  assert.doesNotMatch(home, /<button/);
});
const scope=code=>({type:'ORG',districts:[{regionCode:'R1',districtCode:code}]});
const fixture=()=>({accountId:'one',menus:[sheet,notion],permissions:{callingSheet:editable,callingSheetNotion:readOnly},
  actionScopes:{callingSheet:{read:scope('D1'),write:scope('D1')},callingSheetNotion:{read:scope('D2'),write:scope('D3')}},
  dataScope:{type:'ALL',districts:[]}});

test('each server menu passes its own permissions and action scopes, even when the other sheet has broader rights',()=>{
  const me=fixture(),before=structuredClone(me);
  const context=programContext(me,'callingSheetNotion');
  assert.equal(context.program,notion);assert.deepEqual(context.permissions,readOnly);
  assert.deepEqual(context.actionScopes,me.actionScopes.callingSheetNotion);
  assert.deepEqual(context.me.dataScope,scope('D2'));
  assert.notDeepEqual(context.me.dataScope,me.actionScopes.callingSheet.read);
  assert.equal(context.permissions.write,false);assert.equal(context.permissions.export,false);
  assert.deepEqual(programContext(me,'callingSheet').permissions,editable);assert.deepEqual(me,before);
});

test('Notion-only server menus open independently, and an original-only menu never creates a Notion menu',()=>{
  const me=fixture();me.menus=[notion];delete me.permissions.callingSheet;delete me.actionScopes.callingSheet;
  assert.equal(programContext(me,'callingSheetNotion').program.page,'/pages/callingSheetNotion.html');
  assert.equal(programContext(me,'callingSheet'),null);
  me.menus=[sheet];me.permissions.callingSheet=editable;
  assert.equal(programContext(me,'callingSheetNotion'),null);
  assert.deepEqual(me.menus,[sheet]);
});

test('missing or revoked Notion grants never fall back to the original sheet or legacy source metadata',()=>{
  const me=fixture();me.menus=[{...notion,sourceProgramId:'callingSheet'}];
  delete me.permissions.callingSheetNotion;delete me.actionScopes.callingSheetNotion;
  const context=programContext(me,'callingSheetNotion');
  assert.equal(context.permissions,undefined);assert.equal(context.actionScopes,undefined);
  const refreshed={...me,menus:[]};assert.equal(programContext(refreshed,'callingSheetNotion'),null);
});

test('the independent route uses its own registered module and page without changing server menu order',async()=>{
  assert.deepEqual(legacyRoute('#/callingSheetNotion?roundCode=1'),{programId:'callingSheetNotion',query:'roundCode=1'});
  assert.equal(MODULES.callingSheetNotion,'/assets/modules/calling-sheet-notion.js');
  assert.equal(MODULES.callingSheet,'/assets/modules/calling-sheet.js');
  const me=fixture();assert.deepEqual(menuTree(me.menus)[0].children.map(item=>item.programId),['callingSheet','callingSheetNotion']);
  const html=await readFile(new URL('../frontend/pages/callingSheetNotion.html',import.meta.url),'utf8');
  assert.match(html,/data-program-id="callingSheetNotion"/);assert.match(html,/<h1 class="page-title">콜링시트<\/h1>/);
});

test('shared records keep per-menu query state independent',()=>{
  const values=new Map(),store=createViewStateStore('one',{getItem:key=>values.get(key)??null,
    setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)});
  store.scope('callingSheet').set('sheet-query',{foundFrom:'2026-12-15'});
  store.scope('callingSheetNotion').set('sheet-query',{foundFrom:''});
  assert.deepEqual(store.scope('callingSheet').get('sheet-query'),{foundFrom:'2026-12-15'});
  assert.deepEqual(store.scope('callingSheetNotion').get('sheet-query'),{foundFrom:''});
});
