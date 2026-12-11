'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const compact=s=>s.replace(/\s/g,'');
const simplify=s=>s.replace(/제([0-9]+)동/g,'$1동').replace(/([가-힣]+)[1-9][0-9]*동/g,'$1동');
function extend(data){
 const catalogue=JSON.parse(fs.readFileSync(path.join(root,'data/qualification/residence-areas-20261212.json'),'utf8'));
 const original=data.profiles.filter(p=>!p.id.startsWith('residence-20261212-')&&!p.id.startsWith('baseline-residence-20261212-'));
 const additions=[];
 for(const area of catalogue.areas){
  const names=new Map(area.neighbourhoods.map(n=>[n.name,n]));
  for(const n of area.neighbourhoods)for(const a of n.administrative)if(!names.has(a))names.set(a,{...n,name:a});
  const used=new Set();
  for(const [name,n]of names){
   const locality=area.locality+' '+name;
   const city=area.locality.split(' ').at(-1),province=area.locality.split(' ')[0].replace('특별시','').replace('경기도','경기');
   const prior=original.find(p=>p.basis?.scope==='DONG'&&p.basis.type==='BASELINE_ESTIMATE'&&
    (p.basis.locality===locality||p.basis.locality.startsWith(area.locality+' ')&&p.aliases.includes(city+name)));
   const base=prior||original.find(p=>p.id===n.stationProfileId)||original.find(p=>p.basis?.scope==='STATION'&&p.basis.type==='BASELINE_ESTIMATE'&&p.basis.station===n.station);
   assert(base,'Missing representative station '+n.station);
   const bare=[name,simplify(name),...(name.endsWith('동')&&name.length>2?[name.slice(0,-1)]:[])];
   const variants=[...new Set(bare)].filter(a=>{const key=simplify(a);if(used.has(key))return false;used.add(key);return true;});
   // Preserve established ambiguous/border-town short answers (e.g. 위례 -> 남위례).
   // The qualified city/district spelling is still included for every neighbourhood.
   const aliases=variants.flatMap(a=>[...(!original.some(p=>p.aliases.includes(a)&&(!p.basis.locality.startsWith(area.locality)||p.basis.station!==base.basis.station))?[a]:[]),city+a,province+city+a,compact(area.locality)+a]);
   if(!aliases.length)continue;
   const p=structuredClone(base);p.id='baseline-residence-20261212-'+crypto.createHash('sha256').update(locality).digest('hex').slice(0,14);
   p.label=locality+' · '+base.basis.station+'역 대표 연결';p.aliases=[...new Set(aliases)];
   // Existing rail evidence date remains unchanged; the catalogue is separately versioned.
   p.basis={...p.basis,version:'residence-20261212-v1',locality,scope:'DONG',notes:catalogue.policy};additions.push(p);
  }
 }
 data.profiles=[...original,...additions];data.residenceCatalogue={version:catalogue.version,checkedAt:catalogue.checkedAt,
  areas:catalogue.areas.map(a=>({locality:a.locality,legal:a.legalCount,administrative:a.administrativeCount,source:a.source})),profiles:additions.length,policy:catalogue.policy,
  coordinateSource:catalogue.coordinateSource,coverage:catalogue.coverage};
 data.counts.profiles=data.profiles.length;data.counts.dongProfiles=data.profiles.filter(p=>p.basis.scope==='DONG').length;
 return data;
}
if(require.main===module){const file=path.join(root,'backend/src/main/resources/data/gangdong-travel-baseline-20261207.json');const data=extend(JSON.parse(fs.readFileSync(file,'utf8')));fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n');console.log(JSON.stringify({profiles:data.profiles.length,added:data.residenceCatalogue.profiles}));}
module.exports={extend};
