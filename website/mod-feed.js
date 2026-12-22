"use strict";
// Parses the feed posted by BP_CompanionWebBridge (the in-game mod).
// Records are separated by "~", fields by "|":
//   K|<server secret>   V|1|<map name>   P|<EOS id>|<link code>|<location>   A|<class path>|<location>
//   C|<X=1 Y=2;X=...>   the game's GPS result for 64 fixed points (see calibrate)
//   N|<class>|<note index>|<location>|<note name>|<covered>|<title>   an explorer note or glitch; covered = something solid above it
//   S, T, R, D, Q   the resource scan (see resources.js)   Y, Z, B   the spawn area scan (see spawns.js)
//   U|<EOS id>|<index,index,>   every note that player has unlocked
//   O|<number>|<class>|<location>   a watchtower   J|<EOS id>|<number,number,>   the watchtowers that player has unlocked
// A location is Unreal's vector text: X=1.0 Y=2.0 Z=3.0
const TITLES=require("./note-titles.json"); // note index -> [title, map, kind], from PrimalGameData Explorer Note Entries
const MAP_BOUNDS={dragontopia_wp:{minX:-1900000,maxX:1900000,minY:-1900000,maxY:1900000}};
const DT_MISSIONS=[["DragonT_Outpost_GoldIsland_","Gold island"],["DT_Outpost_DragonRescue_","Dragon Rescue"],["DT_Outpost_FreeDragons_","Free Dragons"],["DT_Outpost_FortressAssault_","Fortress Assault"],["ModularMission_DT_TitanDragonBoss_","Drathorak"]];
const number=(text,axis)=>{const m=new RegExp(`(?:^|\\s)${axis}=(-?\\d+(?:\\.\\d+)?)`).exec(text);return m?Number(m[1]):NaN};
function location(text){const p={x:number(text,"X"),y:number(text,"Y"),z:number(text,"Z")};return [p.x,p.y,p.z].every(Number.isFinite)&&!(p.x===0&&p.y===0&&p.z===0)?p:null}
// area = what the page shows, when the map goes on outside its GPS square.
function gps(p,b,area){const a=area||b,lon=100*(p.x-b.minX)/(b.maxX-b.minX),lat=100*(p.y-b.minY)/(b.maxY-b.minY);return p.x>=a.minX&&p.x<=a.maxX&&p.y>=a.minY&&p.y<=a.maxY?{lat:Math.round(lat*100)/100,lon:Math.round(lon*100)/100}:null}
// The bridge asks the game for the GPS of 64 points along the diagonal, close together near the middle of the world
// and further apart outside it. The game answers in tenths (500 is 50.0), cut off at 0 and 9999, with X = latitude (world Y)
// and Y = longitude (world X). It keeps counting past 1000 beyond the edge. A line through the answers gives the map's true edges.
// calPoint must match the calibration loop in BP_CompanionWebBridge.
const CAL_SCALE=4000,calPoint=i=>(i-32)*Math.abs(i-32)*CAL_SCALE;
function calibrate(text){
  const out=String(text).split(";").filter(Boolean).map(t=>({lat:number(t,"X"),lon:number(t,"Y")}));
  if(out.length!==64)return null;
  const fit=key=>{
    const all=out.map((v,i)=>[calPoint(i),v[key]/10]),p=all.filter(([,v])=>v>0&&v<999.9);if(p.length<2)return null;
    const mx=p.reduce((a,q)=>a+q[0],0)/p.length,my=p.reduce((a,q)=>a+q[1],0)/p.length,sxx=p.reduce((a,q)=>a+(q[0]-mx)**2,0);
    const slope=p.reduce((a,q)=>a+(q[0]-mx)*(q[1]-my),0)/sxx,c=my-slope*mx;
    return slope>0&&p.every(q=>Math.abs(slope*q[0]+c-q[1])<=.15)?[-c/slope,(100-c)/slope]:null;
  };
  const x=fit("lon"),y=fit("lat");
  return x&&y?{minX:x[0],maxX:x[1],minY:y[0],maxY:y[1]}:null;
}
// DevKit test maps often have no usable GPS. Frame everything that is in the map instead, so it can still be checked.
function frame(points,srv){
  const e=srv.extent||={minX:Infinity,maxX:-Infinity,minY:Infinity,maxY:-Infinity};
  for(const p of points){e.minX=Math.min(e.minX,p.x);e.maxX=Math.max(e.maxX,p.x);e.minY=Math.min(e.minY,p.y);e.maxY=Math.max(e.maxY,p.y)}
  if(!Number.isFinite(e.minX))return null;
  const half=Math.max(e.maxX-e.minX,e.maxY-e.minY,10000)*.6,x=(e.minX+e.maxX)/2,y=(e.minY+e.maxY)/2;
  return {minX:x-half,maxX:x+half,minY:y-half,maxY:y+half};
}
// Crate classes are numbered in the game files; these are the names players know them by.
const ARTIFACTS={"1":"the Hunter","2":"the Pack","3":"the Massive","4":"the Devious","5":"the Clever","6":"the Skylord","7":"the Devourer","8":"the Immune","9":"the Strong","10":"the Cunning","11":"the Brute",SE:"the Destroyer","2_SE":"the Gatekeeper","3_SE":"the Crag",AB:"the Depths","2_AB":"the Shadows","3_AB":"the Stalker","4_AB":"the Lost",Desert_Kaiju_EX:"Chaos",ForestKaiju_EX:"Growth",IceKaiju_EX:"the Void"};
function crate(cls){
  const quality=/_Double/i.test(cls)?"double items":"",level=Number(/_Level(\d+)/i.exec(cls)?.[1]),tier=/Tier_?(\d)|_T(\d)(?:_|$)/i.exec(cls),t=tier?.[1]||tier?.[2];
  if(/ElementVeinReward/i.test(cls))return {name:"Element vein reward",detail:"",look:"purple-crate"};
  if(/OceanInstant/i.test(cls))return {name:"Deep sea loot crate",detail:"",look:"red-crate"};
  if(/Horde/i.test(cls))return {name:"Orbital supply drop",detail:words(/Horde_([A-Za-z]+)/i.exec(cls)?.[1]||""),look:"orbital-supply-drop"};
  if(/DamLogs|DenLogs|Beaver/i.test(cls))return {name:"Giant beaver dam",detail:"",look:"giant-beaver-dam"};
  if(/Treasure|Chest|Gift/i.test(cls))return {name:"Treasure chest",detail:t?`tier ${t}`:"",look:"treasure-chest"};
  if(level){
    const cave=/Cave|Dungeon/i.test(cls),desert=/ScorchedEarth/i.test(cls),i=[desert?15:/Aberra/i.test(cls)?20:15,desert?30:/Aberra/i.test(cls)?35:25,desert?45:/Aberra/i.test(cls)?50:35,desert?55:/Aberra/i.test(cls)?65:45,desert?70:/Aberra/i.test(cls)?80:60].filter(v=>level>=v).length,colour=["White","Green","Blue","Purple","Yellow","Red"][i];
    return {name:`${colour} ${/Dungeon/i.test(cls)?"dungeon crate":cave?"cave crate":"supply drop"}`,detail:[`level ${level}`,quality].filter(Boolean).join(", "),look:`${colour.toLowerCase()}-${cave?"crate":"beacon"}`};
  }
  if(t)return {name:/Swamp/i.test(cls)?"Swamp cave crate":/Ice/i.test(cls)?"Ice cave crate":/Underwater/i.test(cls)?"Underwater cave crate":"Cave crate",detail:`tier ${t}`,look:["blue-crate","yellow-crate","red-crate","red-crate"][Math.min(3,t-1)]};
  return {name:"Supply crate",detail:words(cls.replace(/^SupplyCrate_/i,"")),look:"white-crate"};
}
// Most maps end a mission class in Gamma, Beta or Alpha. Genesis missions have a fixed place and an Easy, Medium and Hard
// class for the same spot, so those become one marker and get no difficulty. Outposts also carry a size, which is kept.
// Lost Colony's outposts are missions in the game. These are the names the game shows for them.
const OUTPOSTS={Industrial:"Molten Works",Ranged:"Marksman's Hold",Tame:"Breeding Pits",Training:"Gladiator's Keep"};
function outpost(rest,level){
  const [,kind,...more]=rest.slice(3).split("_"),attack=kind==="Attack",type=attack?more.shift():"",size=more.join(" ");
  const name=attack?OUTPOSTS[type]||`${words(type||"")} outpost`.trim():kind==="Defend"?"Outpost Defense":kind==="ResourceCache"?"Resource Cache":`${words(kind)} outpost`;
  return {name,detail:[attack?"Attack outpost":kind==="Defend"?"Defense outpost":"",size,level].filter(Boolean).join(", "),look:kind==="ResourceCache"?"treasure-chest":"outpost"};
}
const TIERS={gamma:"easy",beta:"medium",alpha:"hard"};
function tier(short){
  const m=/_(Gamma|Beta|Alpha)$/i.exec(short);
  if(m)return {rest:short.slice(0,m.index),level:m[1][0].toUpperCase()+m[1].slice(1).toLowerCase(),...(/^Gen_/i.test(short)?{}:{difficulty:TIERS[m[1].toLowerCase()]})};
  return {rest:/Outpost_/i.test(short)?short:short.replace(/_(Easy|Medium|Hard)$/i,"")};
}
// Many deep sea loot crates spawn inside or below the ground, where nobody can reach them. deep-sea-crates.json lists the spots
// players can reach, as [latitude, longitude] for each map. With "complete": true, crates elsewhere are left out and the spots
// always show. Otherwise the list may miss some, so crates elsewhere stay on the map with a remark. Maps not listed show everything.
const DEEP=require("./deep-sea-crates.json"),DEEP_CRATE=/OceanInstant/i,DEEP_NEAR=1.5;
const deepList=map=>DEEP[String(map).replace(/_WP$/i,"").toLowerCase()];
const deepSpot=(map,c)=>(deepList(map)?.spots||[]).findIndex(([lat,lon])=>Math.hypot(c.lat-lat,c.lon-lon)<=DEEP_NEAR);
const reachable=(map,cls,c)=>!DEEP_CRATE.test(cls)||!deepList(map)?.complete||deepSpot(map,c)>=0;
const words=s=>s.replace(/_/g," ").replace(/([a-z])([A-Z])/g,"$1 $2").replace(/\s+/g," ").trim();
// Ragnarok, Scorched Earth, Lost Colony and The Center use one class for every obelisk, so the colour comes from where it stands (GPS from the ARK wiki).
const OBELISKS={ragnarok:{Red:[35,85.7],Green:[57,38.2],Blue:[18.1,17.3]},scorchedearth:{Red:[71,39.2],Green:[50,74.3],Blue:[17.3,34]},thecenter:{Red:[8.3,59],Green:[34.8,15.8],Blue:[50.7,81.2]}};
function obelisk(map,c){
  const near=Object.entries(OBELISKS[map.replace(/_WP$/i,"").toLowerCase()]||{}).find(([,[lat,lon]])=>Math.hypot(c.lat-lat,c.lon-lon)<5);
  return `${near?near[0]+" o":"O"}belisk terminal`;
}
// Nests that wild creatures make on their own, outside missions. The egg is a separate actor lying in the nest.
const NESTS={WyvernNest:"Wyvern",WyvernNest_Crystal:"Crystal Wyvern",RockDrakeNest:"Rock Drake",CherufeNest:"Magmasaur",DeinonychusNest:"Deinonychus"};
const EGG=/(?:^|\.)DroppedItemGeneric_FertilizedEgg\w*$/,REACH=1500;
// Every point where a creature can nest comes from lists on the map, tagged like MagmasaurNestSpawns.
const NEST_TAGS={dragon:"Wyvern",wyvern:"Wyvern",drake:"Rock Drake",rockdrake:"Rock Drake",cherufe:"Magmasaur"};
function nestName(tag){const s=tag.replace(/_?Nest.*$/i,"").replace(/_/g,"");return s?`${NEST_TAGS[s.toLowerCase()]||words(s)} nest`:"Nest"}
const near=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<REACH;
function classify(path){
  const cls=(path.split(".").pop()||"").replace(/_C$/,"");
  if(EGG.test(cls))return null;
  // Places to transfer between servers: city terminals on Extinction, obelisk terminals on other maps.
  if(/^PrimalStructure_CityTerminal_BP/i.test(cls)){const area=/_BP_(Snow|Desert|Wasteland)$/i.exec(cls)?.[1];return {category:"terminals",name:"City Terminal",detail:area?`${area} style`:"",look:"city-terminal"}}
  if(/^(Center)?TributeTerminal_/i.test(cls)){const c=/_(Red|Green|Blue|Purple)$/i.exec(cls)?.[1];return {category:"terminals",name:/TekCave/i.test(cls)?"Tek Cave terminal":c?`${c} obelisk terminal`:"Obelisk terminal",detail:"",look:"obelisk"}}
  if(!/^[A-Za-z0-9_]{3,120}$/.test(cls)||/(^|_)(Base|Test|LootTest)$/i.test(cls))return null;
  const nest=NESTS[cls]||/^(\w{3,60}?)_?Nest$/.exec(cls)?.[1];if(nest)return {category:"nests",name:`${NESTS[cls]||words(nest)} nest`,detail:"",wild:true};
  if(/^ElementNode_/i.test(cls))return {category:"veins",name:"Element Vein",detail:words(cls.replace(/^ElementNode_/i,""))};
  if(/^MissionType_/i.test(cls)){
    const short=cls.replace(/^MissionType_/i,"");
    if(/^GlitchCounter/i.test(short))return null; // a progress counter, not a place
    if(/^DragonT_Outpost_DragonNest_/i.test(short))return {category:"nests",name:/_Trench/i.test(short)?"Trench dragon nest":"Dragon nest",detail:""};
    const {rest,level,difficulty}=tier(short),known=DT_MISSIONS.find(([prefix])=>(rest+"_").startsWith(prefix));
    if(/^LC_Outpost_\w/i.test(rest))return {category:"outposts",...outpost(rest,level),...(difficulty?{difficulty}:{})};
    const place=known?words(rest.slice(known[0].length)):"";
    return {category:"missions",name:known?known[1]:words(rest),detail:[place,level].filter(Boolean).join(", "),...(difficulty?{difficulty}:{}),...(level||rest===short?{}:{spot:rest})};
  }
  if(/^ArtifactCrate_/i.test(cls))return {category:"artifacts",name:ARTIFACTS[cls.replace(/^ArtifactCrate_/i,"")]?`Artifact of ${ARTIFACTS[cls.replace(/^ArtifactCrate_/i,"")]}`:words(cls.replace(/^ArtifactCrate_/i,"Artifact ")),detail:""};
  if(/Crate|Beacon|Drop|BeaverDam/i.test(cls)){const c=crate(cls);return {category:{"giant-beaver-dam":"dams","orbital-supply-drop":"drops"}[c.look]||"loot",...c}}
  return null;
}
// DevKit Play sessions have no EOS ID, only a name like "Player-PIE-1". Accepted only for servers with "devkit": true.
const EOS=/^[a-fA-F0-9]{32}$/,PIE=/^[A-Za-z0-9 _.-]{1,60}-PIE-\d{1,3}$/,isPlayer=(id,srv)=>EOS.test(id)||srv.devkit===true&&PIE.test(id);
const TOWERS={BigTrees:"Big Trees",ElectricIsland:"Electric Island",ElementalIsland:"Elemental Island",Glaciar:"Glacier",Volcano:"Volcano"};
const SAFE=/^(?!__proto__$|constructor$|prototype$)[A-Za-z0-9_]{2,160}$/;
function parse(text,srv){
  const out={secret:"",map:"",version:0,players:{},codes:{},markers:[],bounds:null,unlocks:{},rejected:[],scan:"",items:{},cells:[],scanDone:false,towerUnlocks:{},spawns:[],loot:[]},towers=[],towerLists=[],actors=[],players=[],notes=[],nestSpots=[];let cal="";
  for(const record of text.split("~")){
    const f=record.split("|");
    if(f[0]==="K")out.secret=f[1]||"";
    else if(f[0]==="V"){out.version=Number(f[1]);out.map=(f[2]||"").slice(0,80)}
    else if(f[0]==="P"&&f.length===4){if(isPlayer(f[1],srv))players.push(f);else out.rejected.push(f[1].slice(0,40))}
    else if(f[0]==="A"&&f.length===3)actors.push(f);
    else if(f[0]==="E"&&f.length===3&&SAFE.test(f[1])&&/nest/i.test(f[1]))nestSpots.push(f);
    else if(f[0]==="C")cal=f[1]||"";
    else if(f[0]==="N"&&f.length>=7&&/^-?\d+$/.test(f[2]))notes.push(f);
    else if(f[0]==="S"&&/^\d{1,12}$/.test(f[1]))out.scan=f[1];
    else if(f[0]==="T"&&f.length===3&&SAFE.test(f[1])&&SAFE.test(f[2]))(out.items[f[1]]||=[]).push(f[2]);
    else if(f[0]==="R"&&f.length===3&&SAFE.test(f[1])){for(const part of f[2].split(";")){const m=/^(-?\d{1,6},-?\d{1,6}):(\d{1,9})(?::(-?\d{1,9}\/-?\d{1,9}\/-?\d{1,9}))?$/.exec(part);if(m)out.cells.push([f[1],m[1],Number(m[2]),m[3]])}}
    else if(f[0]==="D")out.scanDone=true;
    else if(f[0]==="Q"&&/^\d{1,6}$/.test(f[1])&&/^[1-9]\d{0,5}$/.test(f[2]))out.sweep=[Math.min(Number(f[1]),Number(f[2])),Number(f[2])]; // map points visited, all points
    else if(/^(L|M|R2|F|X|H)$/.test(f[0])&&f.length>1)out.loot.push(f); // see loot.js
    else if(f[0]==="Y"&&/^[12]$/.test(f[1]))out.spawns.push([f[1]==="1"?"start":"done"]);
    else if(f[0]==="Z"&&f.length===3&&SAFE.test(f[1]))out.spawns.push(["list",f[1],f[2].split(",").filter(c=>SAFE.test(c)).slice(0,500)]);
    else if(f[0]==="B"&&f.length===5&&SAFE.test(f[1])){const c=location(f[2]),e={x:number(f[3],"X"),y:number(f[3],"Y")};if(c&&e.x>=0&&e.y>=0&&e.x<1e7&&e.y<1e7)out.spawns.push(["area",f[1],c,e,f[4]==="c"])}
    else if(f[0]==="O"&&f.length===4&&/^\d{1,5}$/.test(f[1])&&SAFE.test(f[2]))towers.push(f);
    else if(f[0]==="J"&&f.length===3&&isPlayer(f[1],srv)&&/^[\d,]*$/.test(f[2]))towerLists.push(f);
    else if(f[0]==="U"&&f.length===3&&isPlayer(f[1],srv)&&/^[\d,]*$/.test(f[2]))out.unlocks[f[1].toLowerCase()]=[...new Set(f[2].split(",").filter(Boolean).map(Number))].slice(0,5000);
  }
  out.raw={calibration:cal,fitted:calibrate(cal),players:players.map(p=>p[1]+"|"+p[3]),notes:notes.map(n=>n.slice(0,6).join("|")).slice(0,40),actors:actors.length,nestSpots:nestSpots.slice(0,10).map(n=>n.join("|")),nests:actors.filter(a=>/Nest|FertilizedEgg/.test(a[1])).slice(0,10).map(a=>a.join("|"))};
  if(out.version!==1)throw Error("Unsupported mod feed version");
  const b=srv.mapBounds||MAP_BOUNDS[out.map.toLowerCase()]||calibrate(cal);
  if(b&&["minX","maxX","minY","maxY"].every(k=>Number.isFinite(b[k]))&&b.maxX>b.minX&&b.maxY>b.minY)out.bounds=b;
  if(!out.bounds&&srv.devkit===true){
    const cells=[...out.cells.map(c=>c[1]),...(srv.knownCells||[])].map(k=>k.split(",").map(v=>(Number(v)+.5)*7000)).map(([x,y])=>({x,y}));
    out.bounds=frame([...players.map(p=>location(p[3])),...notes.map(n=>location(n[3])),...actors.map(n=>location(n[2])),...towers.map(n=>location(n[3])),...cells].filter(Boolean),srv);out.framed=!!out.bounds;
  }
  for(const [,rawId,code,where] of players.slice(0,1000)){
    const id=rawId.toLowerCase(),p=location(where),c=p&&out.bounds&&gps(p,out.bounds,srv.area);
    if(/^\d{6}$/.test(code))out.codes[id]=code;
    if(c)out.players[id]={...c,x:p.x,y:p.y,z:p.z};
  }
  const deepUsed=new Set(),seen=new Set(),eggs=actors.filter(a=>EGG.test(a[1])).map(a=>location(a[2])).filter(Boolean);
  const spots=/^dragontopia/i.test(out.map)?[]:nestSpots.slice(0,3000).map(([,tag,where])=>({tag,p:location(where)})).filter(s=>s.p).map(s=>({...s,key:`nests-spot-${Math.round(s.p.x/100)}-${Math.round(s.p.y/100)}`})); // Dragontopia's nests are missions
  if(out.bounds)for(const [,path,where] of actors.slice(0,10000)){
    const found=classify(path),p=location(where),c=found&&p&&gps(p,out.bounds,srv.area);if(!c)continue;
    const {spot,wild,...kind}=found;if(wild){const spotAt=spots.find(s=>near(s.p,p));if(spotAt)spotAt.used=true;kind.state=eggs.some(e=>near(e,p))?"egg":"nest";kind.key=spotAt?.key}
    const key=kind.key;delete kind.key;
    const id=key||`${kind.category}-${spot||path.split(".").pop()}-${Math.round(p.x/100)}-${Math.round(p.y/100)}`;
    const from=/^(missions|outposts|loot|drops|dams|artifacts)$/.test(kind.category)?(path.split(".").pop()||"").replace(/_C$/,""):"";
    if(seen.has(id)){if(from)out.markers.find(m=>m.id===id)?.from?.push(from);continue}seen.add(id);if(from)kind.from=[from];if(DEEP_CRATE.test(path)&&deepList(out.map)){const at=deepSpot(out.map,c);if(at>=0)deepUsed.add(at);else if(deepList(out.map).complete)continue;else kind.detail="may be out of reach"}if(kind.name==="Obelisk terminal")kind.name=obelisk(out.map,c);out.markers.push({id,...kind,...c,x:p.x,y:p.y,z:p.z});
  }
  if(out.bounds&&deepList(out.map)?.complete)deepList(out.map).spots.forEach(([lat,lon],i)=>{ // reachable spots without a crate right now
    const b=out.bounds;if(!deepUsed.has(i))out.markers.push({id:`loot-deepspot-${i}`,category:"loot",name:"Deep sea loot crate",detail:"",look:"red-crate",state:"spot",lat,lon,x:b.minX+lon/100*(b.maxX-b.minX),y:b.minY+lat/100*(b.maxY-b.minY)});
  });
  if(out.bounds)for(const {tag,p,key,used} of spots){ // spots without a nest right now
    const c=gps(p,out.bounds,srv.area);if(used||!c||seen.has(key))continue;
    seen.add(key);out.markers.push({id:key,category:"nests",name:nestName(tag),detail:"",state:"empty",...c,x:p.x,y:p.y,z:p.z});
  }
  if(out.bounds)for(const [,cls,index,where,noteKey,covered,...title] of notes.slice(0,5000)){
    const p=location(where),c=p&&gps(p,out.bounds,srv.area);if(!c)continue;
    const noteIndex=Number(index),known=TITLES.named[noteKey]||(noteKey&&noteKey!=="None"?null:TITLES.entries[noteIndex]);
    const category=/glitch/i.test(cls)||known?.[2]==="glitch"?"glitches":"notes",scope=known?.[2]==="hologram"?"boss":covered==="true"?"cave":undefined;
    const text=known?known[0]:title.join(" ").replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim().slice(0,120);
    const name=text||`${category==="notes"?"Explorer note":"Glitch"}${noteIndex>=0?" #"+noteIndex:""}`;
    const detail=known?.[2]==="dossier"?"Creature dossier":"";
    const id=`${category}-${noteIndex}-${Math.round(p.x/100)}-${Math.round(p.y/100)}`;
    if(seen.has(id))continue;seen.add(id);out.markers.push({id,category,name,...(category==="notes"?{noteName:name}:{}),noteIndex,detail,...(scope?{scope}:{}),...c,x:p.x,y:p.y,z:p.z});
  }
  const towerIds=new Map();
  if(out.bounds)for(const [,n,cls,where] of towers.slice(0,2000)){
    const p=location(where),c=p&&gps(p,out.bounds,srv.area);if(!c)continue;
    const region=/^BP_Watchtower_(.+?)(_C)?$/i.exec(cls)?.[1]||"",id=`watchtowers-${Math.round(p.x/100)}-${Math.round(p.y/100)}`;
    towerIds.set(n,id);if(seen.has(id))continue;seen.add(id);
    out.markers.push({id,category:"watchtowers",name:region?`${TOWERS[region]||words(region)} watchtower`:"Watchtower",detail:"",...c,x:p.x,y:p.y,z:p.z});
  }
  // Numbers only mean something together with the tower list they came with, so keep the marker ids instead.
  if(towerIds.size)for(const [,id,list] of towerLists)out.towerUnlocks[id.toLowerCase()]=[...new Set(list.split(",").map(n=>towerIds.get(n)).filter(Boolean))].sort();
  return out;
}
// How a kind of crate is called and drawn, also when none is on the map.
const crateKind=cls=>{const k=classify(cls+"_C");return k&&/^(outposts|loot|drops|dams|artifacts)$/.test(k.category)?{name:[k.name,k.detail].filter(Boolean).join(", "),look:k.look}:{name:words(cls.replace(/^SupplyCrate_?/i,""))||"Supply crate",look:"white-crate"}};
// Saved markers were sorted by the version that saved them. Sort crates again, so an update shows before the game sends new data.
const resort=(markers,map)=>markers.filter(m=>{
  const cls=m.from?.[0];if(!cls||!/^(missions|loot|drops|dams)$/.test(m.category))return true;
  const k=classify(cls+"_C");if(k)m.category=k.category;if(k?.category==="outposts")Object.assign(m,k);return reachable(map,cls,m);
});
// Supply crates do not survive a restart of the game server, so without a running server they are taken off the map.
// Deep sea spots that are always shown stay, as empty spots.
const withoutCrates=(markers,map)=>markers.flatMap(m=>{
  if(!/^(loot|drops)$/.test(m.category)||m.state==="spot")return [m];
  const {from,...rest}=m;return from&&DEEP_CRATE.test(from[0])&&deepList(map)?.complete&&reachable(map,from[0],m)?[{...rest,state:"spot"}]:[];
});
module.exports={parse,resort,withoutCrates,reachable,crateKind,classify,calibrate,calPoint};
