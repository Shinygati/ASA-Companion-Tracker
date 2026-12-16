"use strict";
// Keeps a saved list of resource locations and turns it into a heat map per resource. The mod scans after a server start, or when
// the website has no list yet. Each scan is added to the list: nodes that happen to be harvested at that moment are not lost.
// The scan arrives in pieces: S|<scan id>, T|<harvest class>|<item class>, R|<harvest class>|<x,y:count:X/Y/Z;...>, D|1 when finished.
// X/Y/Z is the exact spot of one node in that square, so in-game tracking leads to a real node.
const fs=require("node:fs"),path=require("node:path");
const CELL=7000; // world units; must match the resource scan in BP_CompanionWebBridge
const GRID=128,LEVELS=35; // the heat map is GRID x GRID dots with a strength of 0 to LEVELS
const MAX_SPOTS=24,APART=6; // best spots to pin, at least APART percent of the map from each other
const NAMES={Fibers:"Fiber",CorruptedPolymer:"Corrupted Nodule",Silicon:"Silica Pearls",Polymer_Organic:"Organic Polymer",PreservingSalt:"Preserving Salt",RawSalt:"Salt",SubstrateAbsorbent:"Absorbent Substrate",MetalIngot:"Metal Ingot",Gem_BioLum:"Blue Gem",Gem_Fertile:"Green Gem",Gem_Element:"Red Gem",FungalWood:"Fungal Wood",RedSap:"Red Crystalized Sap",BlueSap:"Blue Crystalized Sap",CondensedGas:"Condensed Gas",ElementOre:"Element Ore",ElementDust:"Element Dust",ElementShard:"Element Shard",ApexDrop:"Apex Drop",LeechBlood:"Leech Blood",KeratinSpike:"Keratin",CommonMushroom:"Rare Mushroom",RareMushroom:"Rare Mushroom",RareFlower:"Rare Flower",Propellant:"Propellant",SquidOil:"Oil"};
function itemName(cls){
  const core=String(cls).replace(/_C$/,"").replace(/^PrimalItem(Resource|Consumable)?_?/i,"").replace(/_(Child|Base)$/i,"").replace(/^(Berry|Veggie)_/i,"");
  if(!core||/seed/i.test(core))return null; // seeds come from the same plants as their crop
  const name=NAMES[core]||core.replace(/_/g," ").replace(/([a-z])([A-Z])/g,"$1 $2").replace(/\s+/g," ").trim();
  return name.length<=60?name:null;
}
function merge(old,fresh){
  if(!old)return fresh;
  const out={scan:fresh.scan,items:{...old.items,...fresh.items},cells:{...old.cells},spots:{...old.spots}};
  for(const [cls,cells] of Object.entries(fresh.cells)){
    const c=out.cells[cls]={...out.cells[cls]},s=out.spots[cls]={...out.spots[cls]};
    for(const [k,n] of Object.entries(cells)){c[k]=Math.max(c[k]||0,n);if(fresh.spots?.[cls]?.[k])s[k]=fresh.spots[cls][k]}
  }
  return out;
}
const empty=()=>({map:"",bounds:null,live:null,pending:null});
class Resources{
  constructor(root){this.root=root;this.data=new Map();this.heard=new Map();this.saved=new Map()}
  file(id){return path.join(this.root,`resources-${id}.json`)}
  get(id){
    if(!this.data.has(id)){let d=empty();try{d={...empty(),...JSON.parse(fs.readFileSync(this.file(id),"utf8"))}}catch{}this.data.set(id,d)}
    return this.data.get(id);
  }
  save(id){const f=this.file(id),t=f+".tmp";fs.writeFileSync(t,JSON.stringify(this.get(id)));fs.renameSync(t,f)}
  ingest(id,feed){
    const d=this.get(id);
    if(feed.map&&d.map!==feed.map)Object.assign(d,empty(),{map:feed.map});
    if(feed.bounds)d.bounds=feed.bounds;
    if(!feed.scan||d.live?.scan===feed.scan)return;
    // A different scan id means the game server restarted. What it finds is added to the list piece by piece, because a big map
    // takes many minutes. The list keeps its old scan id until the new scan is finished.
    this.heard.set(id,Date.now());
    if(d.pending?.scan!==feed.scan)d.pending={scan:feed.scan,items:{},cells:{},spots:{}};
    const p=d.pending;p.items=feed.items;
    for(const [cls,cell,count,spot] of feed.cells){const c=p.cells[cls]||={};c[cell]=(c[cell]||0)+count;if(spot)(p.spots[cls]||={})[cell]=spot}
    if(feed.scanDone){d.live=merge(d.live,p);d.pending=null;this.save(id)}
    else if(d.live&&feed.cells.length){d.live={...merge(d.live,p),scan:d.live.scan};if(Date.now()-(this.saved.get(id)||0)>60000){this.saved.set(id,Date.now());this.save(id)}}
  }
  // True when the game server should scan: there is no finished list for this server yet.
  missing(id){return !this.get(id).live}
  source(id){const d=this.get(id);return d.live||d.pending}
  types(id){
    const s=this.source(id),out=new Map();if(!s)return [];
    for(const [cls,cells] of Object.entries(s.cells)){const n=Object.values(cells).reduce((a,b)=>a+b,0);if(n)for(const name of new Set((s.items[cls]||[]).map(itemName).filter(Boolean)))out.set(name,(out.get(name)||0)+n)}
    return [...out].map(([name,count])=>({name,count})).sort((a,b)=>a.name.localeCompare(b.name));
  }
  // A scan is sending pieces right now, also when there is an older list.
  busy(id){return !!this.get(id).pending&&Date.now()-(this.heard.get(id)||0)<90000}
  scanning(id){const d=this.get(id);return !!d.pending&&!d.live}
  // Where a resource grows, never single nodes: a small soft heat map for the whole map, and pins on its best spots.
  view(id,type,bounds){
    const none={heat:"",spots:[]},s=this.source(id),b=bounds||this.get(id).bounds;if(!s||!b||!type)return none;
    type=this.types(id).find(t=>t.name.toLowerCase()===type.toLowerCase())?.name;if(!type)return none;
    const w=b.maxX-b.minX,h=b.maxY-b.minY,squares=new Map();
    for(const [cls,cells] of Object.entries(s.cells)){
      if(!(s.items[cls]||[]).some(i=>itemName(i)===type))continue;
      for(const [key,n] of Object.entries(cells)){
        const [cx,cy]=key.split(",").map(Number),lon=100*((cx+.5)*CELL-b.minX)/w,lat=100*((cy+.5)*CELL-b.minY)/h;if(lon<0||lon>=100||lat<0||lat>=100)continue;
        const v=squares.get(key)||{key,lon,lat,n:0,best:0,at:null};v.n+=n;if(n>v.best){const spot=s.spots?.[cls]?.[key];v.best=n;v.at=spot?spot.split("/").map(Number):[(cx+.5)*CELL,(cy+.5)*CELL]}squares.set(key,v);
      }
    }
    if(!squares.size)return none;
    // Each square gives a soft round dot, a little wider than the square itself.
    const grid=new Float32Array(GRID*GRID),spread=Math.max(1.1,.75*CELL/w*GRID),reach=Math.ceil(spread*3),sq=[...squares.values()];
    for(const {lon,lat,n} of sq){
      const gx=lon/100*GRID-.5,gy=lat/100*GRID-.5;
      for(let y=Math.max(0,Math.ceil(gy-reach));y<=Math.min(GRID-1,gy+reach);y++)for(let x=Math.max(0,Math.ceil(gx-reach));x<=Math.min(GRID-1,gx+reach);x++)grid[y*GRID+x]+=n*Math.exp(-((x-gx)**2+(y-gy)**2)/(2*spread*spread));
    }
    // A few extremely rich places must not make the rest invisible, so "full" is near the top, not the very top.
    const used=[...grid].filter(v=>v>1e-3).sort((p,q)=>p-q),full=used[Math.floor((used.length-1)*.97)]||1;
    // The more of the map it covers, the more only its richer parts stand out.
    const curve=.6+3.2*used.length/grid.length;let heat="";
    for(const v of grid)heat+=Math.round(LEVELS*Math.min(1,v/full)**curve).toString(36);
    const near=(p,r)=>sq.reduce((n,q)=>n+(Math.hypot(p.lon-q.lon,p.lat-q.lat)<=r?q.n:0),0),picked=[],r=v=>Math.round(v*100)/100;
    for(const q of sq)q.heat=grid[Math.floor(q.lat/100*GRID)*GRID+Math.floor(q.lon/100*GRID)];
    for(const q of sq.sort((p,q)=>q.heat-p.heat||q.n-p.n)){if(picked.length>=MAX_SPOTS)break;if(picked.every(p=>Math.hypot(p.lon-q.lon,p.lat-q.lat)>=APART))picked.push(q)}
    return {heat,spots:picked.map(q=>{const [x,y,z]=q.at;return {id:`resources-${type}-${q.key}`,category:"resources",resourceType:type,count:near(q,APART/2),lon:r(100*(x-b.minX)/w),lat:r(100*(y-b.minY)/h),x,y,...(z===undefined?{}:{z})}})};
  }
}
module.exports={Resources,itemName,CELL};
