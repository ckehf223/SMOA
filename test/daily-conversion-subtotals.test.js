import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {parse}=require('../server/legacy/daily-area-report.cjs');
const {collect,workbook}=require('../server/legacy/daily-area-workbook.cjs');
const Excel=require('exceljs');
const organization={nodes:[
  {id:'a',name:'3지역',type:'지역',active:true},
  {id:'d',parentId:'a',name:'1구역',type:'구역',active:true},
],members:[{id:'w',unitId:'d',name:'가상활동D',className:'1',status:'active'}]};

test('handwritten stage totals never override detail rows or add mismatch warnings',()=>{
  const input=`<1구역 일일보고>
날짜: 2026-12-04
찾B: 99/88/77(신규/탈락/유지)
ㅇ신규
12/4 비오픈 여백 가상신규 남 24 가상동 가상역 17 가상활동
ㅇ유지
12/3 비오픈 여백 가상유지 남 24 가상동 가상역 17 가상활동
ㅇ탈락
12/3 비오픈 여백 가상탈락 남 24 가상동 가상역 17 가상활동 차단
만픽: 신규 50건/탈락 40건/유지 30건
ㅇ신규
12.4/개척/노방/여백/가상만픽/남/22//가상동/가상역/18/가상활동/`;
  const parsed=parse(input,2026);
  assert.deepEqual(parsed.warnings,[]);
  assert.deepEqual(parsed.reports[0].changes.map(({name,stage,status})=>[name,stage,status]),[
    ['가상신규','찾B','신규'],['가상탈락','찾B','탈락'],['가상만픽','만픽','신규'],
  ]);
  const result=collect({organization,people:[]},parsed);
  assert.equal(result.findingRows.length,1);
  assert.equal(result.updateRows.length,2);
  assert.equal(result.counts.찾기,1);
  assert.equal(result.counts.업데이트,2);
});

test('a first manpik produces equal finding and manpik dates in the exported daily workbook',async()=>{
  const result=collect({organization,people:[]},parse(`<1구역 일일보고>
날짜: 2026-12-04
[대상자]
만픽|신규|12/3|||가상만픽|||||||가상활동||`,2026));
  const row=result.updateRows[0];
  assert.equal(row.인도자,'가상활동D');
  assert.equal(row.찾B.toISOString().slice(0,10),'2026-12-03');
  assert.deepEqual(row.찾B,row.만픽);
  const book=new Excel.Workbook();await book.xlsx.load(await workbook(result));
  const sheet=book.getWorksheet('업데이트');
  const values=sheet.getRow(1).values;
  for(const field of ['찾B','만픽']) assert.equal(sheet.getRow(2).getCell(values.indexOf(field)).value.toISOString().slice(0,10),'2026-12-03');
});

test('web conversion preserves gospel C/B/A while sharing the gospel date column',()=>{
  const input=`<1구역 일일보고>
날짜: 2026-12-04
[대상자]
복C|신규|12/3|||가상복씨|||||||가상활동||
복B|신규|12/3|||가상복비|||||||가상활동||
복A|신규|12/3|||가상복에이|||||||가상활동||`;
  const parsed=parse(input,2026,{preserveGospelStages:true});
  assert.deepEqual(parsed.reports[0].changes.map(row=>row.stage),['복C','복B','복A']);
  assert.deepEqual(parse(input,2026).reports[0].changes.map(row=>row.stage),['복음방','복음방','복음방']);
  const result=collect({organization,people:[]},parsed);
  assert.deepEqual(result.updateRows.map(row=>row.단계),['복C','복B','복A']);
  for(const row of result.updateRows) assert.ok(row.복신 instanceof Date);
});

test('복C 일반 보고의 교사와 인도자를 구분하고 공통 복음방 양식도 유지한다',()=>{
  const source=`<1구역 일일보고>
날짜: 2026-12-04
복 C: 신규 1건
신규
12.4/개척/노방/여백/가상대상/남/22//가상동/가상역/18/가상교사/가상활동/`;
  const parsed=parse(source,2026,{preserveGospelStages:true});
  const [item]=parsed.reports[0].changes;
  assert.equal(item.stage,'복C');
  assert.equal(item.teacher,'가상교사');
  assert.equal(item.introducer,'가상활동');
  assert.equal(parse(source.replace('복 C','복음방'),2026,{preserveGospelStages:true}).reports[0].changes[0].stage,'복음방');
});
