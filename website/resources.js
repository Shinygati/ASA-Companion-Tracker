"use strict";
// Keeps a saved list of resource locations and turns it into map pins per resource. The mod scans after a server start, or when
// the website has no list yet. Each scan is added to the list: nodes that happen to be harvested at that moment are not lost.
// The scan arrives in pieces: S|<scan id>, T|<harvest class>|<item class>, R|<harvest class>|<x,y:count:X/Y/Z;...>, D|1 when finished.
// X/Y/Z is the exact spot of one node in that square, so in-game tracking leads to a real node.
const fs=require("node:fs"),path=require("node:path");
const CELL=7000; // world units; must match the resource scan in BP_CompanionWebBridge
const MAX_PINS=1500;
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
  constructor(root){this.root=root;this.data=new Map()}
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
    // A different scan id means the game server restarted. The last finished scan stays visible until the new one is done.
    if(d.pending?.scan!==feed.scan)d.pending={scan:feed.scan,items:{},cells:{},spots:{}};
    const p=d.pending;p.items=feed.items;
    for(const [cls,cell,count,spot] of feed.cells){const c=p.cells[cls]||={};c[cell]=(c[cell]||0)+count;if(spot)(p.spots[cls]||={})[cell]=spot}
    if(feed.scanDone){d.live=merge(d.live,p);d.pending=null;this.save(id)}
  }
  // True when the game server should scan: there is no finished list for this server yet.
  missing(id){return !this.get(id).live}
  source(id){const d=this.get(id);return d.live||d.pending}
  types(id){
    const s=this.source(id),out=new Map();if(!s)return [];
    for(const [cls,cells] of Object.entries(s.cells)){const n=Object.values(cells).reduce((a,b)=>a+b,0);if(n)for(const name of new Set((s.items[cls]||[]).map(itemName).filter(Boolean)))out.set(name,(out.get(name)||0)+n)}
    return [...out].map(([name,count])=>({name,count})).sort((a,b)=>a.name.localeCompare(b.name));
  }
  scanning(id){const d=this.get(id);return !!d.pending&&!d.live}
  // Every resource at once, with the pins shared out so no resource hides the others.
  all(id,bounds,max=900){const types=this.types(id),each=Math.max(20,Math.floor(max/Math.max(1,types.length)));return types.flatMap(t=>this.markers(id,t.name,bounds,{max:each}))}
  // Finds one pin again from its id, which records how far its squares were merged.
  pin(id,markerId,type,bounds){const size=Number(/-(\d+)--?\d+,-?\d+$/.exec(markerId)?.[1]);return [1,2,4,8,16,32,64].includes(size)?this.markers(id,type,bounds,{size}).find(m=>m.id===markerId):undefined}
  markers(id,type,bounds,{max=MAX_PINS,size:only}={}){
    const s=this.source(id),b=bounds||this.get(id).bounds;if(!s||!b)return [];
    const all=[];
    for(const [cls,cells] of Object.entries(s.cells)){
      if(!(s.items[cls]||[]).some(i=>(itemName(i)||"").toLowerCase()===type.toLowerCase()))continue;
      for(const [key,n] of Object.entries(cells)){const [x,y]=key.split(",").map(Number);all.push([x,y,n,s.spots?.[cls]?.[key]])}
    }
    // Merge neighbouring squares until the pin count is comfortable to draw.
    for(let size=only||1;;size*=2){
      const bins=new Map();
      for(const [x,y,n,spot] of all){const k=`${Math.floor(x/size)},${Math.floor(y/size)}`,v=bins.get(k)||[0,0,0,0,""];v[0]+=(x+.5)*n;v[1]+=(y+.5)*n;v[2]+=n;if(spot&&n>v[3]){v[3]=n;v[4]=spot}bins.set(k,v)}
      if(!only&&bins.size>max&&size<64)continue;
      const out=[];
      for(const [k,[sx,sy,n,,spot]] of bins){
        const at=spot?spot.split("/").map(Number):null,x=sx/n*CELL,y=sy/n*CELL;
        // A single square is drawn on its real node; merged squares are drawn at their middle but still track a real node.
        const px=at&&size===1?at[0]:x,py=at&&size===1?at[1]:y,lon=100*(px-b.minX)/(b.maxX-b.minX),lat=100*(py-b.minY)/(b.maxY-b.minY);
        if(lat>=0&&lat<=100&&lon>=0&&lon<=100)out.push({id:`resources-${type}-${size}-${k}`,category:"resources",resourceType:type,count:n,lat:Math.round(lat*100)/100,lon:Math.round(lon*100)/100,x:at?at[0]:x,y:at?at[1]:y,...(at?{z:at[2]}:{})});
      }
      return out.sort((a,b)=>b.count-a.count);
    }
  }
}
module.exports={Resources,itemName,CELL};
