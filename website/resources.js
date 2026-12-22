"use strict";
// Keeps a saved list of resource locations and turns it into a heat map per resource. The mod scans after a server start, or when
// the website has no list yet. Each scan is added to the list: nodes that happen to be harvested at that moment are not lost.
// The scan arrives in pieces: S|<scan id>, T|<harvest class>|<item class>, R|<harvest class>|<x,y:count:X/Y/Z;...>, D|1 when finished,
// and Q|<points visited>|<all points> while the scan moves over the map.
// X/Y/Z is the exact spot of one node in that square, so in-game tracking leads to a real node.
const fs=require("node:fs"),path=require("node:path"),zlib=require("node:zlib"),{parts,inPart,square}=require("./layers.js");
const CELL=7000; // world units; must match the resource scan in BP_CompanionWebBridge
const GRID=128,LEVELS=35; // the heat map is GRID x GRID dots with a strength of 0 to LEVELS
const MAX_SPOTS=24,APART=6; // best spots to pin, at least APART percent of the map from each other
const NAMES={Fibers:"Fiber",CorruptedPolymer:"Corrupted Nodule",Silicon:"Silica Pearls",Polymer_Organic:"Organic Polymer",PreservingSalt:"Preserving Salt",RawSalt:"Salt",SubstrateAbsorbent:"Absorbent Substrate",MetalIngot:"Metal Ingot",Gem_BioLum:"Blue Gem",Gem_Fertile:"Green Gem",Gem_Element:"Red Gem",FungalWood:"Fungal Wood",RedSap:"Red Crystalized Sap",BlueSap:"Blue Crystalized Sap",CondensedGas:"Condensed Gas",ElementOre:"Element Ore",ElementDust:"Element Dust",ElementShard:"Element Shard",ApexDrop:"Apex Drop",LeechBlood:"Leech Blood",KeratinSpike:"Keratin",CommonMushroom:"Rare Mushroom",RareMushroom:"Rare Mushroom",RareFlower:"Rare Flower",Propellant:"Propellant",SquidOil:"Oil",Mushroom_Aquatic:"Aquatic Mushroom",Mushroom_Ascerbic:"Ascerbic Mushroom",Mushroom_Auric:"Auric Mushroom",JellyVenom:"Bio Toxin",ChitinPaste:"Cementing Paste",RawMeat_Fish:"Raw Fish Meat",Polymer_Organic_Child:"Organic Polymer"};
function itemName(cls){
  const core=String(cls).replace(/_C$/,"").replace(/^PrimalItem(Resource|Consumable)?_?/i,"").replace(/_(Child|Base)$/i,"").replace(/^(Berry|Veggie)_/i,"");
  if(!core||/seed/i.test(core))return null; // seeds come from the same plants as their crop
  if(/^(Weapon|Armor|Ammo)/.test(core))return null; // gear lying in old wrecks and tool boxes is not a resource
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
const empty=()=>({map:"",bounds:null,live:null,pending:null,partial:null,shipped:0,fullAt:0,layered:false});
// Finished scans of official maps that come with the website, so those maps have all their resources from the start.
// The game server's own scans are still added to them. Raise SHIPPED when a file in scans/ changes. See make-scan.js.
const SHIPPED=2;
function shippedScan(map){
  if(!/^[A-Za-z0-9_]{1,80}$/.test(map))return null;
  try{return JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname,"scans",map.replace(/_WP$/,"")+".json.gz"))))}catch(e){if(e.code!=="ENOENT")console.warn(`scans: ${map} could not be read (${e.message}).`);return null}
}
const FRESH=30*86400000; // a server's own complete scan is used this long before the game server scans again
const QUIET=1800000; // an unfinished scan that sent nothing for this long is asked for again
class Resources{
  constructor(root){this.root=root;this.data=new Map();this.sweeps=new Map();this.heard=new Map();this.saved=new Map()}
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
    if(d.map&&d.shipped!==SHIPPED){
      const {bounds,...s}=shippedScan(d.map)||{};d.shipped=SHIPPED;d.bounds||=bounds||null;
      if(s.cells){if(parts(d.map)&&!d.layered){d.live=d.partial=null;d.layered=true}d.live=d.live?merge(s,d.live):d.partial?{...merge(s,d.partial),scan:"shipped"}:{scan:"shipped",...s};d.partial=null;this.save(id)}
    }
    if(!feed.scan||d.live?.scan===feed.scan)return;
    // A different scan id means the game server restarted. What it finds is added to the list piece by piece, because a big map
    // takes many minutes. The list keeps its old scan id until the new scan is finished.
    this.heard.set(id,Date.now());
    const sweep=feed.sweep||this.sweeps.get(id);
    if(feed.sweep){const [at,of]=feed.sweep,was=this.sweeps.get(id);this.sweeps.set(id,[at,of,was?.[0]===at&&was[1]===of?was[2]:Date.now()])}else if(feed.scanDone)this.sweeps.delete(id);
    if(d.pending?.scan!==feed.scan){
      // The game restarted before its first scan was finished: keep what that one had found.
      if(d.pending&&!d.live)d.partial=merge(d.partial,d.pending);
      d.pending={scan:feed.scan,items:{},cells:{},spots:{}};
    }
    // Older versions of the mod mixed the parts of a map like Genesis. The first list that keeps them apart replaces such a list.
    if(!d.layered&&parts(d.map)&&feed.cells.some(c=>square(c[1]).up)){d.layered=true;d.live=d.partial=null;d.fullAt=0}
    const p=d.pending;p.items={...p.items,...feed.items};
    for(const [cls,cell,count,spot] of feed.cells){const c=p.cells[cls]||={};c[cell]=(c[cell]||0)+count;if(spot)(p.spots[cls]||={})[cell]=spot}
    if(feed.scanDone){d.live=merge(d.live||d.partial,p);d.pending=d.partial=null;if(sweep&&sweep[0]>=sweep[1])d.fullAt=Date.now();this.save(id)}
    else if(feed.cells.length){if(d.live){
        // Only what just came in, because the whole list can have hundreds of thousands of entries.
        const l=d.live;Object.assign(l.items,p.items);
        for(const [cls,cell] of feed.cells){const c=l.cells[cls]||={},spot=p.spots[cls]?.[cell];c[cell]=Math.max(c[cell]||0,p.cells[cls][cell]);if(spot)(l.spots[cls]||={})[cell]=spot}
      }
      if(Date.now()-(this.saved.get(id)||0)>30000){this.saved.set(id,Date.now());this.save(id)}}
  }
  // Loads what comes with the website for this map, before the game server has sent anything.
  preload(id,map){const d=this.get(id);if(d.map||shippedMaps.includes(map))this.ingest(id,{map:d.map||map+"_WP"})}
  // True when the game server should scan: there is no finished list for this server yet.
  // An unfinished one that is still coming in counts as a list, so restarting the website does not make the game start over.
  missing(id){
    const d=this.get(id);if(d.live)return false;if(!d.pending)return true;
    if(!this.heard.has(id))this.heard.set(id,Date.now());
    return Date.now()-this.heard.get(id)>QUIET;
  }
  // True when the list covers the whole map, so the game server does not have to scan at all: a scan that came with the website,
  // or one of its own that visited every part of the map.
  complete(id){const d=this.get(id);return !!d.live&&(!parts(d.map)||d.layered)&&(shippedMaps.includes(d.map.replace(/_WP$/,""))||Date.now()-(d.fullAt||0)<FRESH)}
  source(id){const d=this.get(id);return d.live||(d.partial&&d.pending?merge(d.partial,d.pending):d.pending)}
  types(id){
    const s=this.source(id),out=new Map();if(!s)return [];
    for(const [cls,cells] of Object.entries(s.cells)){const n=Object.values(cells).reduce((a,b)=>a+b,0);if(n)for(const name of new Set((s.items[cls]||[]).map(itemName).filter(Boolean)))out.set(name,(out.get(name)||0)+n)}
    return [...out].map(([name,count])=>({name,count})).sort((a,b)=>a.name.localeCompare(b.name));
  }
  // Where the scan is now, in percent of the map. The mod visits a square grid row by row, from the north-west corner.
  // It stands still while players are online; the longest wait for one point is about 20 seconds.
  scanner(id){
    const s=this.busy(id)&&this.sweeps.get(id);if(!s)return null;
    const [at,of,since]=s,n=Math.round(Math.sqrt(of)),i=Math.min(at,of-1);if(n*n!==of)return null;
    return {lon:100*(i%n+.5)/n,lat:100*(Math.floor(i/n)+.5)/n,size:100/n,percent:this.percent(id),paused:Date.now()-since>45000};
  }
  // A scan is sending pieces right now, also when there is an older list.
  // How much of the map the game server has visited, in percent, or null when no scan is going on.
  percent(id){const s=this.get(id).pending&&this.sweeps.get(id);return s?Math.floor(100*s[0]/s[1]):null}
  busy(id){return !!this.get(id).pending&&Date.now()-(this.heard.get(id)||0)<90000}
  scanning(id){const d=this.get(id);return !!d.pending&&!d.live}
  // One view for each part of the map, or one for the whole map: {<part>: {heat, spots}}
  views(id,type,bounds,whole=false,area=undefined){const list=whole?null:parts(this.get(id).map);return list?Object.fromEntries(list.map(p=>[p.id,this.view(id,type,bounds,p)])):{all:this.view(id,type,bounds,area)}}
  // Where a resource grows, never single nodes: a small soft heat map for the whole map, and pins on its best spots.
  // On a map with several parts, only the squares of one part.
  view(id,type,bounds,part){
    const none={heat:"",spots:[]},s=this.source(id),b=bounds||this.get(id).bounds;if(!s||!b||!type)return none;
    type=this.types(id).find(t=>t.name.toLowerCase()===type.toLowerCase())?.name;if(!type)return none;
    const w=b.maxX-b.minX,h=b.maxY-b.minY,p=part||b,pw=p.maxX-p.minX,ph=p.maxY-p.minY,squares=new Map();
    for(const [cls,cells] of Object.entries(s.cells)){
      if(!(s.items[cls]||[]).some(i=>itemName(i)===type))continue;
      for(const [key,n] of Object.entries(cells)){
        const spot=s.spots?.[cls]?.[key],q=square(key),{x:cx,y:cy}=q;if(part&&!inPart(part,q.up?part.above??1e12:spot?Number(spot.split("/")[2]):0))continue;
        const X=(cx+.5)*CELL,Y=(cy+.5)*CELL;if(X<p.minX||X>=p.maxX||Y<p.minY||Y>=p.maxY)continue;
        const lon=100*((cx+.5)*CELL-b.minX)/w,lat=100*((cy+.5)*CELL-b.minY)/h;if(!part&&(lon<0||lon>=100||lat<0||lat>=100))continue;
        const v=squares.get(key)||{key,lon,lat,n:0,best:0,at:null};v.n+=n;if(n>v.best){v.best=n;v.at=spot?spot.split("/").map(Number):[(cx+.5)*CELL,(cy+.5)*CELL]}squares.set(key,v);
      }
    }
    if(!squares.size)return none;
    // Each square gives a soft round dot, a little wider than the square itself.
    const grid=new Float32Array(GRID*GRID),spread=Math.max(1.1,.75*CELL/pw*GRID),reach=Math.ceil(spread*3),sq=[...squares.values()];
    // The heat map covers the part that is shown, the pins keep the GPS of the whole map.
    const gridX=lon=>(b.minX+lon/100*w-p.minX)/pw*GRID,gridY=lat=>(b.minY+lat/100*h-p.minY)/ph*GRID;
    for(const {lon,lat,n} of sq){
      const gx=gridX(lon)-.5,gy=gridY(lat)-.5;
      for(let y=Math.max(0,Math.ceil(gy-reach));y<=Math.min(GRID-1,gy+reach);y++)for(let x=Math.max(0,Math.ceil(gx-reach));x<=Math.min(GRID-1,gx+reach);x++)grid[y*GRID+x]+=n*Math.exp(-((x-gx)**2+(y-gy)**2)/(2*spread*spread));
    }
    // A few extremely rich places must not make the rest invisible, so "full" is near the top, not the very top.
    const used=[...grid].filter(v=>v>1e-3).sort((p,q)=>p-q),full=used[Math.floor((used.length-1)*.97)]||1;
    // The more of the map it covers, the more only its richer parts stand out.
    const curve=.6+3.2*used.length/grid.length;let heat="";
    for(const v of grid)heat+=Math.round(LEVELS*Math.min(1,v/full)**curve).toString(36);
    const near=(p,r)=>sq.reduce((n,q)=>n+(Math.hypot(p.lon-q.lon,p.lat-q.lat)<=r?q.n:0),0),picked=[],r=v=>Math.round(v*100)/100;
    for(const q of sq)q.heat=grid[Math.min(GRID-1,Math.floor(gridY(q.lat)))*GRID+Math.min(GRID-1,Math.floor(gridX(q.lon)))];
    for(const q of sq.sort((p,q)=>q.heat-p.heat||q.n-p.n)){if(picked.length>=MAX_SPOTS)break;if(picked.every(p=>Math.hypot(p.lon-q.lon,p.lat-q.lat)>=APART))picked.push(q)}
    return {heat,spots:picked.map(q=>{const [x,y,z]=q.at;return {id:`resources-${type}-${q.key}`,category:"resources",resourceType:type,count:near(q,APART/2),lon:r(100*(x-b.minX)/w),lat:r(100*(y-b.minY)/h),x,y,...(z===undefined?{}:{z})}})};
  }
}
const shippedMaps=(()=>{try{return fs.readdirSync(path.join(__dirname,"scans")).filter(f=>/^[A-Za-z0-9_]+\.json\.gz$/.test(f)).map(f=>f.slice(0,-8))}catch{return []}})();
module.exports={Resources,itemName,shippedMaps,CELL};
