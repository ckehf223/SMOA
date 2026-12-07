'use strict';
// Data preparation only. Runtime classification makes no network/model calls.
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const crypto=require('node:crypto'),{Readable}=require('node:stream'),Excel=require('exceljs');
const root=path.resolve(__dirname,'..'),source=path.join(root,'data/transit-source');
const {routes:approvedRoutes,broadAreas,stationAliases,mapSha256}=require('./gangdong-approved-areas.cjs');
const VERSION='gangdong-20261207-v3',BUILT='2026-12-07',UPSTREAM='9bccc10ddd2d850585dceb01c2c42ee41785cda1';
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
 function estimate(node,access){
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
 function profile(id,label,aliases,candidates,access,locality,scope){
  const options=candidates.map(n=>estimate(n,access)).sort((a,b)=>a.pm-b.pm||a.am-b.am||a.node.id.localeCompare(b.node.id));
  const selected=options[0],uniqueStations=[...new Set([selected.node.station_name,...selected.steps.map(e=>byId.get(e.to_node_id).station_name)])];
  const max=Math.max(selected.am,selected.pm),min=selected.lower;
  const p={id,label,aliases:[...new Set(aliases)],samples:SLOTS.map(slot=>({slot,minutes:slot.endsWith('_AM')?selected.am:selected.pm})),
   sourceUrl:'https://data.seoul.go.kr/dataList/OA-12034/A/1/datasetView.do',checkedAt:BUILT,
   basis:{type:'BASELINE_ESTIMATE',version:VERSION,locality,station:selected.node.station_name,
    path:uniqueStations.join(' → '),lowerMinutes:min,upperMinutes:max,
    notes:(scope==='AREA'?'구·시 대표 역들의 중간값으로 연결, 접근 '+access+'분 가정.':scope==='DONG'?'동명에 연결된 대표 역까지 접근 '+access+'분 가정.':'역 주변 도보 접근 '+access+'분 가정.')+
      ' 열차·환승 기준 '+Math.ceil(selected.base)+'분 + 첫 대기 '+selected.firstWait+'분. 5분 단위의 러프한 대표 예상값. 월수금은 같은 평일 기준. 실제 관측 통계가 아닌 공개자료 기반 예상값. 버스·급행 미반영. 45분 초과 예상은 자동 X로 확정하지 않음.',scope}};
  assert(p.aliases.length&&min>=0&&max>0&&max<1000);profiles.push(p);return p;
 }
 for(const group of groups){
  const name=group[0].station_name,ambiguous=groups.filter(g=>g[0].station_name===name).length>1;
  const lines=group.map(n=>n.line_key).join('/');
  const address=addressesFile.rows.find(row=>group.some(n=>row['역번호'].padStart(4,'0')===n.id||normal(row['역명'])===normal(n.station_name)&&row['호선']===n.line_key));
  const locality=address?address['지번주소'].trim().split(/\s+/).slice(0,2).join(' ').replace('서울툭별시','서울특별시'):'';
  const p=profile('baseline-station-'+group[0].id,name+'역'+(ambiguous?' ('+lines+')':'')+' 주변',
   [name+'역',name,...group.map(n=>n.line_key+'호선'+name+'역')],group,10,locality,'STATION');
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
  profile('baseline-area-'+hash(key).slice(0,14),key+' 대표권역',aliases,a.nodes,15,key,'DONG');
 }
 // Coarse unmarked districts use a representative estimate instead of an arbitrary station match.
 const districts=new Map();for(const a of areas.values()){
  const key=a.province+' '+a.city;let list=districts.get(key);if(!list){list=[];districts.set(key,list);}list.push(...a.nodes);
 }
 for(const [locality,list]of districts){
  const ordered=[...new Map(list.map(n=>[n.id,n])).values()].sort((a,b)=>estimate(a,15).am-estimate(b,15).am);
  const representative=ordered[Math.floor(ordered.length/2)],city=locality.split(' ').at(-1);
  profile('baseline-district-'+hash(locality).slice(0,14),locality+' 대략 권역',[city,locality.replace(/\s/g,'')],[representative],15,locality,'AREA');
 }
 // Policy approval: empty samples intentionally do not assert a measured journey time.
 const approvedIds=new Set();for(const route of approvedRoutes)for(const name of route.stations){
  const n=nodes.find(n=>n.line_key===route.line&&n.station_name===name);assert(n,'Missing highlighted station '+route.line+' '+name);approvedIds.add(n.id);
 }
 function approved(id,label,aliases,locality,station,scope,route){profiles.push({id,label,aliases:[...new Set(aliases)],samples:[],sourceUrl:'',checkedAt:BUILT,
  basis:{type:'MAP_APPROVED',version:VERSION,locality,station,path:route,lowerMinutes:0,upperMinutes:0,scope,
   notes:'사용자 제공 강조 지도(2026-12-07)에 따른 이동 조건 우선 통과. 실측 소요분을 뜻하지 않음. 나이·전공·월수금 일정은 별도로 판별.'}});}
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
 for(const [key,a]of areas)if(a.nodes.some(n=>approvedIds.has(n.id)))approved('approved-dong-'+hash(key).slice(0,14),key+' · 지도 생활권 통과',[a.dong,...(a.dong.endsWith('동')&&a.dong.length>2?[a.dong.slice(0,-1)]:[]),a.city+a.dong,a.province+a.city+a.dong],key,'','DONG','강조 역의 동 생활권');
 for(const [locality,aliases]of broadAreas)approved('approved-area-'+hash(locality).slice(0,14),locality+' · 대략 생활권 통과',aliases,locality,'','AREA','강조 구간을 구·시·신도시 단위로 입력하는 경우');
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
  approvedMap:{providedAt:BUILT,sha256:mapSha256,routes:approvedRoutes,broadAreas:broadAreas.map(([locality,aliases])=>({locality,aliases})),policy:'Highlighted stations and their dong living areas always pass travel; coarse core areas are accepted; other areas use rough estimates.'},
  sources:[
   {title:'서울교통공사 역간거리 및 소요시간',url:'https://data.seoul.go.kr/dataList/OA-12034/A/1/datasetView.do',file:'official-station-times.csv',sha256:timesFile.sha256,dataDate:'2024-08-10'},
   {title:'서울교통공사 역주소 및 전화번호',url:'https://data.seoul.go.kr/dataList/OA-12035/A/1/datasetView.do',file:'official-station-address.csv',sha256:addressesFile.sha256,dataDate:'2025-03-18'},
   {title:'공공데이터 기반 수도권 전철 가공 그래프',url:'https://github.com/minseok852/subway-etl/tree/'+UPSTREAM,revision:UPSTREAM,nodesSha256:nodesFile.sha256,edgesSha256:edgesFile.sha256}],
  attribution:'서울교통공사·행정안전부 공개 교통자료(공공누리 제1유형/출처표시) 및 minseok852/subway-etl 가공자료를 이용함. 시간표 기반 구간과 좌표 기반 추정 구간을 포함하며 실측 통계로 표시하지 않음.',
  assumptions:{stationAccessMinutes:10,dongAccessMinutes:15,districtMethod:'median representative station',firstWait:'half nominal headway rounded up',roundingMinutes:5,weekdaySessions:'same rough weekday estimate; not per-slot measured statistics',removedNonTimeTransferPenaltySeconds:180,routeModes:'rail local only; no buses or express; >45min estimate requires review',expiry:'static versioned baseline and map approval remain until replaced; observed map profiles keep their validity period'},
  validation:{officialAdjacentPairs:calibration.length,maxDifferenceSeconds:Math.max(...calibration.map(r=>r.deltaSeconds)),calibration},
  counts:{nodes:nodes.length,edges:edges.length,stationProfiles:groups.length,dongProfiles:areas.size,districtProfiles:districts.size,approvedProfiles:profiles.filter(p=>p.basis.type==='MAP_APPROVED').length,approvedStations:groups.filter(g=>g.some(n=>approvedIds.has(n.id))).length,profiles:profiles.length},profiles};
 const out=path.join(root,'backend/src/main/resources/data/gangdong-travel-baseline-20261207.json');await fs.mkdir(path.dirname(out),{recursive:true});await fs.writeFile(out,JSON.stringify(data,null,2)+'\n');
 const examples=['강동역','천호역','군자역','오금역','잠실역','강남역','광화문역','하남검단산역','오금동'];
 console.log(JSON.stringify({counts:data.counts,bytes:(await fs.stat(out)).size,unmappedAddressStations:[...new Set(unmapped)],examples:examples.map(alias=>{const p=profiles.find(p=>p.aliases.includes(alias));return {input:alias,am:p?.samples[0].minutes,pm:p?.samples[1].minutes,path:p?.basis.path};})}));
 return data;
}
if(require.main===module)build().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={build};
