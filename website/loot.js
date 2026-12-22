"use strict";
// Where items can come from. The mod reads the loot of the crates and missions on this server, as they are after ini settings and other mods:
//   L|<C crate, M mission or O ini setting><class>|...   M|<weight>|...|<entries>   R2|<mission class>|<count>|<reward table>
//   F|<crate class>|<items that were inside one, class,quality,blueprint;>   X|<crate classes>|<points where they can spawn>
//   H|<item class>|<its name in the game>
// Players only ever see which kinds of crate can give an item. What is inside a crate on the map is never sent to a browser:
// items known only from crate contents stay hidden until MIN_SEEN crates of that kind have been read.
const fs=require("node:fs"),path=require("node:path");
const NAMES=require("./item-names.json"); // item class -> name, from the DevKit
const MIN_SEEN=3,NEAR=3000,MAX_PLACES=1500,OLD=15*60000,SEEN_DAYS=14;
const today=()=>Math.floor(Date.now()/86400000);
const CLASS=/^[A-Za-z0-9_.-]{2,160}$/,bare=s=>String(s).split(".").pop().replace(/_C$/,"");
const tidy=s=>s.replace(/^PrimalItem(Resource|Consumable|Structure|Armor|Ammo|Skin|Trophy|Costume|Dye|Artifact)?_?/,"").replace(/^Weapon(?=[A-Z])/,"").replace(/_/g," ").replace(/([a-z])([A-Z])/g,"$1 $2").replace(/\s+/g," ").trim();
const point=t=>{const g=a=>{const m=new RegExp(`(?:^|\\s)${a}=(-?\\d+(?:\\.\\d+)?)`).exec(t);return m?Number(m[1]):NaN},p={x:g("X"),y:g("Y"),z:g("Z")};return Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z)?p:null};
// Artifacts, trophies, skins and dyes are "other".
function typeOf(cls){
  if(/Saddle/i.test(cls))return "saddle";
  if(/^PrimalItem(Structure|_Structure)/i.test(cls))return "structure";
  if(/^PrimalItemArmor/i.test(cls))return "armour";
  if(/^PrimalItem(_Weap|Ammo|_Tek(Rifle|Sniper|Grenade)|WeaponAttachment)/i.test(cls))return "weapon";
  return "other";
}
const SHOW={saddle:"saddle",structure:"structure",armour:"armour",weapon:"weapon",other:"other"};
// Items of one set's entries. An entry that can never be picked (weight or chance 0) is left out.
function entryItems(text){
  const out=[];
  for(const e of text.split(";")){
    const i=e.indexOf(":");if(i<0)continue;const [weight,,,,,,,chance]=e.slice(0,i).split(",").map(Number);if(weight===0||chance===0)continue;
    const items=e.slice(i+1).split("/").filter(Boolean).map(t=>{const p=t.lastIndexOf("+");return [bare(p<0?t:t.slice(0,p)),p<0?0:Number(t.slice(p+1))]}).filter(([c])=>CLASS.test(c)&&c!=="None");
    const weighted=items.some(([,w])=>w>0);for(const [c,w] of items)if(!weighted||w>0)out.push(c);
  }
  return out;
}
const empty=()=>({map:"",sources:{},seen:{},spots:[],names:{}});
class Loot{
  constructor(root){this.root=root;this.data=new Map();this.cache=new Map()}
  file(id){return path.join(this.root,`loot-${id}.json`)}
  get(id){if(!this.data.has(id)){let d=empty();try{d={...empty(),...JSON.parse(fs.readFileSync(this.file(id),"utf8"))}}catch{}this.data.set(id,d)}return this.data.get(id)}
  save(id){const f=this.file(id),t=f+".tmp";fs.writeFileSync(t,JSON.stringify(this.get(id)));fs.renameSync(t,f)}
  // restarted = the game server started reading everything again. Loot that does not come back within 15 minutes was removed.
  ingest(id,map,records,restarted=false){
    const d=this.get(id),late=d.old&&Date.now()-d.oldAt>OLD;
    if(!records.length&&!restarted&&!late&&d.map===map)return;
    if(late){for(const k of d.old)delete d.sources[k];delete d.old;delete d.oldAt}
    if(restarted&&d.map===map){d.old=Object.keys(d.sources);d.oldAt=Date.now()}
    const back=k=>{if(d.old)d.old=d.old.filter(o=>o!==k)};
    if(map&&d.map!==map)Object.assign(d,empty(),{map,old:undefined});
    let source=null,spots=null;const day=today();
    for(const f of records){
      if(f[0]==="L"){const key=f[1]||"";back(key[0]+bare(key.slice(1)));source=/^[CMO]/.test(key)&&CLASS.test(bare(key.slice(1)))?d.sources[key[0]+bare(key.slice(1))]={items:[],...(key[0]==="O"&&f[5]==="1"?{append:true}:{}),...(key[0]==="M"&&d.sources[key[0]+bare(key.slice(1))]?.table?{table:d.sources[key[0]+bare(key.slice(1))].table}:{})}:null}
      else if(f[0]==="M"){if(source&&Number(f[1])!==0)source.items=[...new Set([...source.items,...entryItems(f.slice(5).join("|"))])].slice(0,4000)}
      else if(f[0]==="R2"&&CLASS.test(bare(f[1]))){const list=(f[3]||"").split(";").flatMap(e=>{const i=e.indexOf(":");return i<0||Number(e.split(",")[0])===0?[]:e.slice(i+1).split("/").map(bare).filter(c=>CLASS.test(c)&&c!=="None")});back("M"+bare(f[1]));if(list.length)(d.sources["M"+bare(f[1])]||={items:[]}).table=[...new Set(list)].slice(0,4000)}
      else if(f[0]==="F"&&CLASS.test(bare(f[1]))){const s=d.seen[bare(f[1])]||={n:0,items:{}};s.n=Math.min(1e6,s.n+1);for(const e of (f[2]||"").split(";").slice(0,500)){const c=bare(e.split(",")[0]);if(CLASS.test(c))s.items[c]=day}for(const c in s.items)if(day-s.items[c]>SEEN_DAYS)delete s.items[c]}
      else if(f[0]==="X"){const crates=[...new Set((f[1]||"").split(",").filter(Boolean).map(t=>t.split("+")).filter(([,w])=>Number(w)!==0).map(([c])=>bare(c)).filter(c=>CLASS.test(c)&&c!=="None"))],points=(f[2]||"").split(";").map(point).filter(Boolean).map(p=>[p.x,p.y,p.z].map(Math.round)).slice(0,2000);if(!spots)spots=d.spots=[];if(crates.length&&points.length&&spots.length<3000)spots.push({crates,points})}
      else if(f[0]==="H"&&CLASS.test(bare(f[1]))){const n=f.slice(2).join(" ").replace(/<[^>]*>|[\x00-\x1f]/g," ").replace(/\s+/g," ").trim().slice(0,80);if(n)d.names[bare(f[1])]=n}
    }
    this.cache.delete(id);this.save(id);
  }
  name(id,cls){return this.get(id).names[cls]||NAMES[cls]||tidy(cls)||cls}
  // item name -> {classes, crates, missions}
  index(id){
    if(this.cache.has(id))return this.cache.get(id);
    const d=this.get(id),out=new Map(),add=(cls,kind,from)=>{const name=this.name(id,cls),key=name.toLowerCase(),v=out.get(key)||{name,classes:new Set(),crates:new Set(),missions:new Set()};v.classes.add(cls);v[kind].add(from);out.set(key,v)};
    // Ini settings also name crates of other maps, so a crate counts once it was seen here or has a place here where it can spawn.
    const crates=new Set([...Object.keys(d.sources).filter(k=>k[0]==="C").map(k=>k.slice(1)),...Object.keys(d.seen),...d.spots.flatMap(s=>s.crates)]);
    for(const c of crates){
      const set=d.sources["O"+c],own=d.sources["C"+c]?.items||[],seen=d.seen[c];
      // An ini setting replaces a crate's loot unless it says to add to it.
      const list=set&&set.items.length?(set.append?[...own,...set.items]:set.items):own;
      for(const i of new Set([...list,...(seen&&seen.n>=MIN_SEEN?Object.keys(seen.items):[])]))add(i,"crates",c);
    }
    for(const [k,s] of Object.entries(d.sources))if(k[0]==="M")for(const i of new Set([...s.items,...(s.table||[])]))add(i,"missions",k.slice(1));
    this.cache.set(id,out);return out;
  }
  // Item class -> name, for everything the item finder lists.
  classes(id){return new Map([...this.index(id).values()].map(v=>[[...v.classes][0]+"_C",v.name]))}
  ready(id){return this.index(id).size>0}
  search(id,query,type,max=200){
    const words=String(query).toLowerCase().split(/\s+/).filter(Boolean),rows=[];
    for(const v of this.index(id).values()){const cls=[...v.classes][0],t=typeOf(cls);if((!type||type==="all"||SHOW[t]===type)&&words.every(w=>v.name.toLowerCase().includes(w)))rows.push({name:v.name,type:t,cls,crates:v.crates.size,missions:v.missions.size})}
    rows.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));return {total:rows.length,items:rows.slice(0,max)};
  }
  // Every place that can give the item. markers = what is on the map now; crate(cls) names and draws a kind of crate.
  places(id,name,markers,bounds,crate,reachable=()=>true,area=null){
    const v=this.index(id).get(String(name).toLowerCase());if(!v)return null;
    const here=[],placed=new Set(),of=(m,set)=>(m.from||[]).filter(c=>set.has(c));
    for(const m of markers){const from=/^(missions|outposts)$/.test(m.category)?of(m,v.missions):of(m,v.crates);if(from.length){here.push({...m,state:"here"});from.forEach(c=>placed.add(c))}}
    const spots=new Map();
    if(bounds)for(const s of this.get(id).spots){
      const all=s.crates.filter(c=>v.crates.has(c));if(!all.length)continue;
      for(const [x,y,z] of s.points){const at={lat:100*(y-bounds.minY)/(bounds.maxY-bounds.minY),lon:100*(x-bounds.minX)/(bounds.maxX-bounds.minX)},from=all.filter(c=>reachable(this.get(id).map,c,at));if(!from.length)continue;from.forEach(c=>placed.add(c));const key=`${Math.round(x/500)},${Math.round(y/500)}`,o=spots.get(key)||{x,y,z,from:new Set()};from.forEach(c=>o.from.add(c));spots.set(key,o)}
    }
    const maybe=[];
    for(const [key,o] of spots){
      if(here.some(m=>!/^(missions|outposts)$/.test(m.category)&&Math.hypot(m.x-o.x,m.y-o.y)<NEAR))continue;
      const lat=100*(o.y-bounds.minY)/(bounds.maxY-bounds.minY),lon=100*(o.x-bounds.minX)/(bounds.maxX-bounds.minX);const a=area||bounds;if(!(o.x>=a.minX&&o.x<=a.maxX&&o.y>=a.minY&&o.y<=a.maxY))continue;
      const kinds=[...o.from].map(crate),names=[...new Set(kinds.map(k=>k.name))];
      maybe.push({id:`lootspot-${key.replace(",","_")}`,category:"lootspots",name:names.length>2?`${names.length} kinds of crate`:names.join(" or "),detail:"",look:kinds[0].look,state:"spot",lat:Math.round(lat*100)/100,lon:Math.round(lon*100)/100,x:o.x,y:o.y,z:o.z});
    }
    const other=[...new Set([...[...v.crates].filter(c=>!placed.has(c)).map(c=>crate(c).name),...[...v.missions].filter(c=>!placed.has(c)).map(c=>/^MissionType_LC_Outpost_/i.test(c)?crate(c).name:tidy(c.replace(/^MissionType_/,""))+" mission")])].sort();
    return {name:v.name,classes:[...v.classes],places:[...here,...maybe].slice(0,MAX_PLACES),other};
  }
}
module.exports={Loot,typeOf,bare,tidy};
