'use strict';
// Data preparation only. Runtime classification makes no network/model calls.
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const crypto=require('node:crypto'),{Readable}=require('node:stream'),Excel=require('exceljs');
const root=path.resolve(__dirname,'..'),source=path.join(root,'data/transit-source');
const {routes:approvedRoutes,broadAreas,stationAliases,mapSha256}=require('./gangdong-approved-areas.cjs');
const VERSION='gangdong-20261209-v5',BUILT='2026-12-09',MAP_DATE='2026-12-07',UPSTREAM='9bccc10ddd2d850585dceb01c2c42ee41785cda1';
const SLOTS=['MON_AM','MON_PM','WED_AM','WED_PM','FRI_AM','FRI_PM'];
const normal=s=>String(s).normalize('NFKC').replace(/\([^)]*\)/g,'').replace(/\s/g,'').replace(/역$/,'');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
async function csv(name,encoding,numbers=[]){
 const bytes=await fs.readFile(path.join(source,name));
 const book=new Excel.Workbook(),sheet=await book.csv.read(Readable.from([new TextDecoder(encoding).decode(bytes)]),{map:x=>x});
 const columns=sheet.getRow(1).values.slice(1).map(x=>String(x).replace(/^\uFEFF/,'').trim()),rows=[];
 for(let i=2;i<=sheet.rowCount;i++){
  const values=sheet.getRow(i).values.slice(1),row={};
  columns.forEach((k,n)=>{const value=values[n]??'';row[k]=numbers.includes(k)&&value!==''?Number(value):String(value);});
  for(const k of numbers)assert(Number.isFinite(row[k]),name+' numeric '+k);
  rows.push(row);
 }
 return {rows,sha256:hash(bytes)};
}
async function build(){
 const [nodesFile,edgesFile,addressesFile,timesFile]=await Promise.all([
  csv('output_station_nodes.csv','utf-8',['lat','lon']),csv('output_station_edges.csv','utf-8',['seconds']),
  csv('official-station-address.csv','euc-kr'),csv('official-station-times.csv','euc-kr')]);
 const nodes=nodesFile.rows,edges=edgesFile.rows,byId=new Map(nodes.map(n=>[n.id,n]));
 assert.equal(nodes.length,801);assert.equal(edges.length,1900);assert.equal(byId.size,nodes.length);
 const destination=nodes.find(n=>n.station_name==='강동'&&n.line_key==='5');assert(destination);
 const reverse=new Map(nodes.map(n=>[n.id,[]]));
 for(const edge of edges){
  assert(byId.has(edge.from_node_id)&&byId.has(edge.to_node_id)&&edge.seconds>0);
  // Upstream transfer weights include a 180s route preference penalty, not physical elapsed time.
  const seconds=edge.seconds-(edge.edge_type==='TRANSFER'&&edge.source!=='SHARED'?180:0);
  assert(seconds>0);reverse.get(edge.to_node_id).push({...edge,seconds});
 }
 const distance=new Map([[destination.id,0]]),next=new Map(),visited=new Set();
 while(true){
  let current=null,best=Infinity;for(const[id,d]of distance)if(!visited.has(id)&&d<best){current=id;best=d;}
  if(current==null)break;visited.add(current);
  for(const edge of reverse.get(current)){
   const d=best+edge.seconds;if(d<(distance.get(edge.from_node_id)??Infinity)){
    distance.set(edge.from_node_id,d);next.set(edge.from_node_id,edge);
   }
  }
 }
 assert.equal(visited.size,nodes.length,'Disconnected upstream graph');
 function route(node){const steps=[],seen=new Set();let id=node.id;while(id!==destination.id){assert(!seen.has(id));seen.add(id);const e=next.get(id);assert(e);steps.push(e);id=e.to_node_id;}return steps;}
 const headway={'2':4,'5':8,'7':6,'경의·중앙선':15,'경춘선':20,'수인분당선':10,'신분당선':8,'서해선':15,'경강선':15,'인천국제공항선':12,'GTX-A':20};
 function estimate(node,access=0){
  const steps=route(node),base=distance.get(node.id)/60,estimated=steps.some(s=>!['TIMETABLE','SHARED','MANUAL'].includes(s.source));
  const firstWait=node.id===destination.id?0:Math.ceil((headway[node.line_key]||8)/2);
  const am=Math.max(5,Math.round((base+access+firstWait)/5)*5);
  const pm=am;
  return {node,steps,base,am,pm,firstWait,lower:Math.floor(base+Math.min(access,5)+firstWait/2),estimated};
 }
 // Merge same-name transfer nodes only when their public coordinates are close.
 const km=(a,b)=>{const rad=x=>x*Math.PI/180;const v=Math.sin(rad(a.lat-b.lat)/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(rad(a.lon-b.lon)/2)**2;return 6371*2*Math.atan2(Math.sqrt(v),Math.sqrt(1-v));};
 const groups=[];for(const node of nodes){let group=groups.find(g=>g[0].station_name===node.station_name&&km(g[0],node)<1.1);if(!group){group=[];groups.push(group);}group.push(node);}
 const profiles=[],nodeToProfile=new Map();
 const groupFor=node=>groups.find(g=>g.some(n=>n.id===node.id));
 function representative(list){
  const unique=[...new Map(list.map(n=>[n.station_name,n])).values()];
  const center={lat:unique.reduce((s,n)=>s+n.lat,0)/unique.length,lon:unique.reduce((s,n)=>s+n.lon,0)/unique.length};
  return [...unique].sort((a,b)=>km(a,center)-km(b,center)||a.id.localeCompare(b.id))[0];
 }
 const campusAliases={
  '성신여대입구':['성신여대','성신여자대학교','성신여대수정캠퍼스','성신여자대학교수정캠퍼스','성신여대돈암캠퍼스'],
  '미아':['성신여대운정그린캠퍼스','성신여자대학교운정그린캠퍼스','운정그린캠퍼스','성신여대미아캠퍼스'],
  '한성대입구':['한성대','한성대학교']
 };
 function profile(id,label,aliases,candidates,access,locality,scope){
  const options=candidates.map(n=>estimate(n,access)).sort((a,b)=>a.pm-b.pm||a.am-b.am||a.node.id.localeCompare(b.node.id));
  const selected=options[0],uniqueStations=[...new Set([selected.node.station_name,...selected.steps.map(e=>byId.get(e.to_node_id).station_name)])];
  const max=Math.max(selected.am,selected.pm),min=Math.min(max,selected.lower);
  const p={id,label,aliases:[...new Set(aliases)],samples:SLOTS.map(slot=>({slot,minutes:slot.endsWith('_AM')?selected.am:selected.pm})),
   sourceUrl:'https://data.seoul.go.kr/dataList/OA-12034/A/1/datasetView.do',checkedAt:BUILT,
   basis:{type:'BASELINE_ESTIMATE',version:VERSION,locality,station:selected.node.station_name,
    path:uniqueStations.join(' → '),lowerMinutes:min,upperMinutes:max,
    notes:(scope==='AREA'?'구·시의 등록 역 중심에 가까운 대표역 사용. 정확한 거주 위치는 알 수 없음.':scope==='DONG'?'동에 등록된 역 중심에 가까운 대표역 사용.':'입력한 역 또는 대학의 인근 역 사용.')+
      ' 집→출발역 도보·버스 접근시간 0분(제외). 역→강동역 열차·환승 기준 '+Math.ceil(selected.base)+'분 + 첫 대기 '+selected.firstWait+'분. 5분 단위의 러프한 예상값. 실측 통계 아님. 급행 미반영. 45분 초과 예상은 관리자 검토.',scope}};
  assert(p.aliases.length&&min>=0&&max>0&&max<1000);profiles.push(p);return p;
 }
 for(const group of groups){
  const name=group[0].station_name,ambiguous=groups.filter(g=>g[0].station_name===name).length>1;
  const lines=group.map(n=>n.line_key).join('/');
  const address=addressesFile.rows.find(row=>group.some(n=>row['역번호'].padStart(4,'0')===n.id||normal(row['역명'])===normal(n.station_name)&&row['호선']===n.line_key));
  const locality=address?address['지번주소'].trim().split(/\s+/).slice(0,2).join(' ').replace('서울툭별시','서울특별시'):'';
  const p=profile('baseline-station-'+group[0].id,name+'역'+(ambiguous?' ('+lines+')':'')+' 주변',
   [name+'역',name,...group.map(n=>n.line_key+'호선'+name+'역'),...(stationAliases[name]||[]),...(campusAliases[name]||[])],group,0,locality,'STATION');
  for(const node of group)nodeToProfile.set(node.id,p);
 }
 const areas=new Map(),unmapped=[];
 for(const row of addressesFile.rows){
  const parts=row['지번주소'].trim().split(/\s+/),province=parts[0].replace('서울툭별시','서울특별시'),city=parts[1];
  let dong=parts.find((p,i)=>i>=2&&/^[가-힣0-9]+(?:동[0-9]*가?|가|읍|면)$/.test(p));if(!dong)continue;
  if(/^[0-9]+가$/.test(dong)){const pos=parts.indexOf(dong);dong=parts[pos-1]+dong;}
  const node=byId.get(row['역번호'].padStart(4,'0'))||nodes.find(n=>normal(n.station_name)===normal(row['역명'])&&n.line_key===row['호선']);
  if(!node){unmapped.push(normal(row['역명']));continue;}
  const key=[province,city,dong].join(' ');let area=areas.get(key);if(!area){area={province,city,dong,nodes:[]};areas.set(key,area);}area.nodes.push(node);
 }
 for(const[key,a]of areas){
  const variants=[a.dong,...(a.dong.endsWith('동')&&a.dong.length>2?[a.dong.slice(0,-1)]:[])];
  // Distinguish qualified localities while keeping common unqualified legal dong answers usable.
  const aliases=variants.flatMap(d=>[d,a.city+d,a.province+a.city+d,a.province.replace('특별시','').replace('광역시','')+a.city+d]);
  profile('baseline-area-'+hash(key).slice(0,14),key+' 대표권역',aliases,groupFor(representative(a.nodes)),0,key,'DONG');
 }
 // Adjacent neighbourhoods without a station address need an explicit representative connection.
 // Qualified Wirye answers stay separate because the new town spans three municipalities.
 const neighbours=[
  {id:'geumgwang',locality:'경기도 성남시 중원구 금광동',aliases:['금광동','금광','성남금광동','성남시금광동','성남중원구금광동','성남중원구금광'],stations:['단대오거리','남한산성입구'],line:'8'},
  {id:'wirye-seongnam',locality:'경기도 성남시 수정구 위례동',aliases:['위례','위례동','위례신도시','성남위례','성남시위례','성남위례동','성남시위례동','성남수정구위례동','성남수정구위례'],stations:['남위례'],line:'8'},
  {id:'wirye-hanam',locality:'경기도 하남시 학암동',aliases:['하남위례','하남시위례','하남위례동','하남시위례동','하남위례신도시','하남시위례신도시','학암동','학암'],stations:['남위례'],line:'8'},
  {id:'wirye-songpa',locality:'서울특별시 송파구 위례동 장지동',aliases:['송파위례','송파구위례','송파위례동','송파구위례동','송파위례신도시','송파구위례신도시','서울위례','서울위례동','서울위례신도시'],stations:['장지'],line:'8'},
 ];
 for(const a of neighbours){
  const candidates=a.stations.map(name=>{const node=nodes.find(n=>n.station_name===name&&n.line_key===a.line);assert(node,'Missing neighbouring station '+name);return node;});
  const p=profile('baseline-neighbour-'+a.id,a.locality+' 대표역 연결',a.aliases,candidates,0,a.locality,'DONG');
  p.basis.notes='지역명과 인근 대표역의 명시적 연결('+a.stations.join(' / ')+'). '+
   (a.id==='wirye-seongnam'?'도시가 없는 위례 입력은 남위례역 대표값이며 성남·하남·송파의 상세주소는 구분. ':'')+
   p.basis.notes.replace('동에 등록된 역 중심에 가까운 대표역 사용.','실제 주소별 최단 접근역을 검색한 값은 아님.');
 }
 // Coarse unmarked districts use a representative estimate instead of an arbitrary station match.
 const districts=new Map();for(const a of areas.values()){
  const key=a.province+' '+a.city;let list=districts.get(key);if(!list){list=[];districts.set(key,list);}list.push(...a.nodes);
 }
 for(const [locality,list]of districts){
  const station=representative(list),city=locality.split(' ').at(-1);
  profile('baseline-district-'+hash(locality).slice(0,14),locality+' 대략 권역',[city,...(city.endsWith('시')?[city.slice(0,-1)]:[]),locality.replace(/\s/g,'')],groupFor(station),0,locality,'AREA');
 }
 // Policy approval: empty samples intentionally do not assert a measured journey time.
 const approvedIds=new Set();for(const route of approvedRoutes)for(const name of route.stations){
  const n=nodes.find(n=>n.line_key===route.line&&n.station_name===name);assert(n,'Missing highlighted station '+route.line+' '+name);approvedIds.add(n.id);
 }
 function approved(id,label,aliases,locality,station,scope,route){profiles.push({id,label,aliases:[...new Set(aliases)],samples:[],sourceUrl:'',checkedAt:BUILT,
  basis:{type:'MAP_APPROVED',version:VERSION,locality,station,path:route,lowerMinutes:0,upperMinutes:0,scope,
   notes:'사용자 제공 강조 지도(2026-12-07)에 따른 이동 조건 우선 통과. 실측 소요분을 뜻하지 않음. 집→역 접근시간 제외. 나이·학과직종은 별도로 판별.'}});}
 for(const group of groups.filter(g=>g.some(n=>approvedIds.has(n.id)))){
  const name=group[0].station_name,official=addressesFile.rows.find(a=>normal(a['역명'])===normal(name));
  let locality=official?official['지번주소'].trim().split(/\s+/).slice(0,2).join(' '):'서울특별시';
  if(['별내','다산'].includes(name))locality='경기도 남양주시';
  if(['동구릉','구리','장자호수공원'].includes(name))locality='경기도 구리시';
  if(name==='강일')locality='서울특별시 강동구';
  if(['하남풍산','하남시청','하남검단산','미사'].includes(name))locality='경기도 하남시';
  const route=approvedRoutes.filter(r=>r.stations.includes(name)).map(r=>r.line+' '+r.stations[0]+'~'+r.stations.at(-1)).join(' / ');
  approved('approved-station-'+group[0].id,name+'역 주변 · 지도 통과',[name+'역',name,...(stationAliases[name]||[])],locality,name,'STATION',route);
 }
 const calibration=[];let previous=null;
 for(const row of timesFile.rows){
  const node=nodes.find(n=>n.line_key===row['호선']&&normal(n.station_name)===normal(row['역명']));
  if(previous&&node&&['5','8'].includes(node.line_key)&&previous.line_key===node.line_key){
   const edge=edges.find(e=>e.from_node_id===previous.id&&e.to_node_id===node.id&&e.edge_type==='RIDE');
   const parts=row['소요시간'].split(':').map(Number),expected=parts.length===2?parts[0]*60+parts[1]:NaN;
   if(edge&&expected>0){const delta=Math.abs(edge.seconds-expected);assert(delta<=180,'Official time discrepancy: '+previous.station_name+' to '+node.station_name);calibration.push({from:previous.station_name,to:node.station_name,officialSeconds:expected,graphSeconds:edge.seconds,deltaSeconds:delta});}
  }
  previous=node;
 }
 assert(calibration.length>=40,'Insufficient independent 5/8 line comparison');
 const data={schemaVersion:1,version:VERSION,generatedAt:BUILT,destination:'강동역',
  approvedMap:{providedAt:MAP_DATE,sha256:mapSha256,routes:approvedRoutes,policy:'Highlighted physical stations always pass travel. Dong/district answers map to a representative station; no whole-district unconditional approvals.'},
  neighbourhoodSources:[{url:'https://www.seongnam.go.kr/contents/down/History/HistoryOfSeongnamCity_4.pdf',mapping:'금광동 → 단대오거리 / 남한산성입구(사용자 인근역 확인)'},{url:'https://www.songpa.go.kr/www/contents.do?key=2601',mapping:'위례신도시의 성남·하남·송파 행정구역 구분'},{url:'https://www.songpa.go.kr/child/contents.do?key=3667',mapping:'송파 위례 → 장지역 대표 연결'}],
  campusSources:[{url:'https://www.sungshin.ac.kr/main_kor/10962/subview.do',mappings:{수정캠퍼스:'성신여대입구',운정그린캠퍼스:'미아'}},{url:'https://hansung.ac.kr/edubank/5744/subview.do',mappings:{한성대학교:'한성대입구'}}],
  sources:[
   {title:'서울교통공사 역간거리 및 소요시간',url:'https://data.seoul.go.kr/dataList/OA-12034/A/1/datasetView.do',file:'official-station-times.csv',sha256:timesFile.sha256,dataDate:'2024-08-10'},
   {title:'서울교통공사 역주소 및 전화번호',url:'https://data.seoul.go.kr/dataList/OA-12035/A/1/datasetView.do',file:'official-station-address.csv',sha256:addressesFile.sha256,dataDate:'2025-03-18'},
   {title:'공공데이터 기반 수도권 전철 가공 그래프',url:'https://github.com/minseok852/subway-etl/tree/'+UPSTREAM,revision:UPSTREAM,nodesSha256:nodesFile.sha256,edgesSha256:edgesFile.sha256}],
  attribution:'서울교통공사·행정안전부 공개 교통자료(공공누리 제1유형/출처표시) 및 minseok852/subway-etl 가공자료를 이용함. 시간표 기반 구간과 좌표 기반 추정 구간을 포함하며 실측 통계로 표시하지 않음.',
  assumptions:{stationAccessMinutes:0,dongAccessMinutes:0,districtMethod:'nearest station to centroid of registered stations; expands physical interchange nodes',firstWait:'half nominal headway rounded up',roundingMinutes:5,weekdaySessions:'single rough station-to-station estimate; not per-slot measured statistics',removedNonTimeTransferPenaltySeconds:180,routeModes:'rail local only; residential access excluded; >45min estimate requires review',expiry:'static versioned baseline and map approval remain until replaced; observed map profiles keep their validity period'},
  validation:{officialAdjacentPairs:calibration.length,maxDifferenceSeconds:Math.max(...calibration.map(r=>r.deltaSeconds)),calibration},
  counts:{nodes:nodes.length,edges:edges.length,stationProfiles:groups.length,dongProfiles:areas.size+neighbours.length,districtProfiles:districts.size,approvedProfiles:profiles.filter(p=>p.basis.type==='MAP_APPROVED').length,approvedStations:groups.filter(g=>g.some(n=>approvedIds.has(n.id))).length,profiles:profiles.length},profiles};
 require('./extend-residence-profiles.cjs').extend(data);
 const out=path.join(root,'backend/src/main/resources/data/gangdong-travel-baseline-20261207.json');await fs.mkdir(path.dirname(out),{recursive:true});await fs.writeFile(out,JSON.stringify(data,null,2)+'\n');
 const examples=['강동역','천호역','군자역','오금역','잠실역','강남역','광화문역','하남검단산역','오금동'];
 console.log(JSON.stringify({counts:data.counts,bytes:(await fs.stat(out)).size,unmappedAddressStations:[...new Set(unmapped)],examples:examples.map(alias=>{const p=profiles.find(p=>p.aliases.includes(alias));return {input:alias,am:p?.samples[0].minutes,pm:p?.samples[1].minutes,path:p?.basis.path};})}));
 return data;
}
if(require.main===module)build().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={build};
