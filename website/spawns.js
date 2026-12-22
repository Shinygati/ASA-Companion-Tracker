"use strict";
// Wild creature spawn areas. The mod walks the game's spawn managers and sends, in pieces:
//   Y|1 = a new scan starts   Z|<container>|<creature class,creature class,>   B|<container>|<centre>|<half size>|<c = cave>   Y|2 = finished
// A container is the game's list of creatures, shared by many areas. The last finished scan is kept in spawns-<id>.json.
const fs=require("node:fs"),path=require("node:path");
const NAMES=require("./creature-names.json"); // creature class -> name, from the ARK wiki's creature IDs
const MAX_AREAS=1500;
const tidy=s=>s.replace(/_/g," ").replace(/([a-z])([A-Z])/g,"$1 $2").replace(/\s+/g," ").trim();
function creatureName(cls){
  const id=String(cls).replace(/_C$/,"");if(!/^[A-Za-z0-9_-]{2,120}$/.test(id))return null;
  if(NAMES[id])return NAMES[id];
  const plain=id.replace(/_(Outpost|Minion|Trailer|DracoHydraTaming|UmbraTaming|LuminaTaming|STA)(_.*)?$/i,"");if(plain!==id&&NAMES[plain])return NAMES[plain]; // copies of a creature made for missions
  // Map versions add a word to the end, such as Rex_Character_BP_Aberrant.
  const m=/^(.+?_Character_BP)_(.+)$/i.exec(id);if(m&&NAMES[m[1]])return `${NAMES[m[1]]} (${tidy(m[2])})`.slice(0,60);
  return tidy(id.replace(/_?Character_?BP_?/i," ").replace(/_BP$/i,"")).slice(0,60)||null;
}
const isBase=cls=>{const id=String(cls).replace(/_C$/,""),m=/^(.+?_Character_BP)_(.+)$/i.exec(id);return !!(NAMES[id]||m&&NAMES[m[1]])};
const empty=()=>({map:"",bounds:null,live:null});
class Spawns{
  constructor(root){this.root=root;this.data=new Map();this.pending=new Map()}
  file(id){return path.join(this.root,`spawns-${id}.json`)}
  get(id){if(!this.data.has(id)){let d=empty();try{d={...empty(),...JSON.parse(fs.readFileSync(this.file(id),"utf8"))}}catch{}this.data.set(id,d)}return this.data.get(id)}
  save(id){const f=this.file(id),t=f+".tmp";fs.writeFileSync(t,JSON.stringify(this.get(id)));fs.renameSync(t,f)}
  ingest(id,feed){
    const d=this.get(id);
    if(feed.map&&d.map!==feed.map){Object.assign(d,empty(),{map:feed.map});this.pending.delete(id)}
    if(feed.bounds)d.bounds=feed.bounds;
    for(const [kind,...v] of feed.spawns||[]){
      const p=this.pending.get(id);
      if(kind==="start")this.pending.set(id,{lists:{},areas:{}});
      else if(!p)continue; // the start went to an earlier run of the website, so wait for the next full scan
      else if(kind==="list")p.lists[v[0]]=v[1];
      else if(kind==="area"){const [list,c,e,cave]=v,a=[list,...[c.x,c.y,c.z,Math.max(500,e.x),Math.max(500,e.y)].map(Math.round),cave?1:0];p.areas[a.join()]=a}
      else if(kind==="done"){d.live={lists:p.lists,areas:Object.values(p.areas)};this.pending.delete(id);this.save(id)}
    }
  }
  scanning(id){return this.pending.has(id)&&!this.get(id).live}
  // Every list that can spawn this creature.
  listsFor(live,type){const t=type.toLowerCase();return new Set(Object.entries(live.lists).filter(([,c])=>c.some(x=>(creatureName(x)||"").toLowerCase()===t)).map(([k])=>k))}
  types(id){
    const {live}=this.get(id);if(!live)return [];
    const per={},out=new Map(),mods=new Set();for(const a of live.areas)per[a[0]]=(per[a[0]]||0)+1;
    for(const [list,classes] of Object.entries(live.lists))if(per[list])for(const n of new Set(classes.map(creatureName).filter(Boolean)))out.set(n,(out.get(n)||0)+per[list]);
    for(const c of Object.values(live.lists).flat())if(!isBase(c))mods.add(creatureName(c));
    return [...out].map(([name,count])=>({name,count,...(mods.has(name)?{mod:true}:{})})).sort((a,b)=>a.name.localeCompare(b.name));
  }
  areas(id,type,bounds,area){ // area = what the page shows, when that is more than the GPS square
    const d=this.get(id),b=bounds||d.bounds;if(!d.live||!b||!type)return [];
    type=this.types(id).find(t=>t.name.toLowerCase()===type.toLowerCase())?.name;if(!type)return [];
    const lists=this.listsFor(d.live,type),seen=new Map(),lon=x=>100*(x-b.minX)/(b.maxX-b.minX),lat=y=>100*(y-b.minY)/(b.maxY-b.minY),r=v=>Math.round(v*100)/100,clip=(v,lo,hi)=>Math.min(hi,Math.max(lo,v)),edge=area?[lon(area.minX),lon(area.maxX),lat(area.minY),lat(area.maxY)]:[0,100,0,100];
    for(const [list,x,y,z,ex,ey,cave] of d.live.areas){
      if(!lists.has(list))continue;
      const x1=clip(lon(x-ex),edge[0],edge[1]),x2=clip(lon(x+ex),edge[0],edge[1]),y1=clip(lat(y-ey),edge[2],edge[3]),y2=clip(lat(y+ey),edge[2],edge[3]);if(x2<=x1||y2<=y1)continue;
      const key=`${x},${y},${ex},${ey}`;if(seen.has(key))continue;
      seen.set(key,{id:`spawns-${type}-${key}`,category:"spawns",name:type,lat:r((y1+y2)/2),lon:r((x1+x2)/2),left:r(x1),top:r(y1),width:r(x2-x1),height:r(y2-y1),...(cave?{scope:"cave"}:{}),x,y,z});
    }
    return [...seen.values()].sort((a,c)=>c.width*c.height-a.width*a.height).slice(0,MAX_AREAS); // large ones first, so small ones are drawn on top
  }
}
module.exports={Spawns,creatureName};
