"use strict";
const $=id=>document.getElementById(id);
const LAYERS=[["all","All","map-icon"],["missions","Missions","mission-area"],["outposts","Outposts","outpost"],["nests","Nests","dragon-nest"],["veins","Element veins","element-node"],["watchtowers","Watchtowers","obelisk"],["terminals","Terminals","city-terminal"],["loot","Supply crates","blue-beacon"],["drops","Orbital supply drops","orbital-supply-drop"],["dams","Beaver dams","giant-beaver-dam"],["artifacts","Artifacts","artifact-of-the-hunter"],["notes","Explorer notes","notehelena"],["glitches","Glitches","notehln-a"],["resources","Resources","metal"]];
const LABEL={...Object.fromEntries(LAYERS),resources:"Resource",spawns:"Spawn area",lootspots:"Crate spot"};
const memory={get(k,d){try{const v=localStorage.getItem("asa."+k);return v===null?d:JSON.parse(v)}catch{return d}},set(k,v){try{localStorage.setItem("asa."+k,JSON.stringify(v))}catch{}}};
const state={servers:[],server:"",data:{enabled:{},markers:[],resourceTypes:[],generatedAt:null,refreshSeconds:30},resource:"",resourceViews:{},heat:"",pins:[],view:"",youIn:"",creature:"",areas:[],item:"",itemType:"all",items:[],itemTotal:0,places:[],itemOther:[],layer:"all",tab:memory.get("tab","map"),creatureScope:"all",towers:"all",nests:"all",difficulty:"all",scope:"all",query:"",chosen:null,you:null,scanner:null,track:null,trackSupported:false,online:false,arrivedAt:0,busy:false};

/* ---------- small helpers ---------- */
function el(tag,props={},...kids){const e=document.createElement(tag);for(const [k,v] of Object.entries(props)){if(k==="class")e.className=v;else if(k in e)e[k]=v;else e.setAttribute(k,v)}e.append(...kids.filter(k=>k!==null&&k!==undefined));return e}
function svg(id){const s=document.createElementNS("http://www.w3.org/2000/svg","svg"),u=document.createElementNS("http://www.w3.org/2000/svg","use");u.setAttribute("href","#i-"+id);s.setAttribute("aria-hidden","true");s.append(u);return s}
const fixed=n=>n.toFixed(1);
async function api(path,options){const r=await fetch("api/"+path,{cache:"no-store",credentials:"same-origin",...options});const x=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error(x.error||"The website did not answer. Try again."),{status:r.status});return x}
const post=(path,data)=>api(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
let toastTimer;function toast(text){$("toast").textContent=text;$("toast").hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{$("toast").hidden=true},4200)}

/* ---------- maps with several parts ---------- */
// Genesis is two maps on top of each other, so the page shows one part at a time. Other maps are one part that covers GPS 0 to 100.
const WHOLE={id:"",left:0,top:0,width:100,height:100};
const views=()=>current()?.views||[];
const part=()=>views().find(v=>v.id===state.view)||views()[0]||WHOLE;
const inView=(p,v=part())=>!Number.isFinite(p.z)||(v.above===undefined||p.z>=v.above)&&(v.below===undefined||p.z<v.below);
const partOf=p=>views().find(v=>inView(p,v))||part();
const px=lon=>{const v=part();return 100*(lon-v.left)/v.width},py=lat=>{const v=part();return 100*(lat-v.top)/v.height};
const onMap=p=>inView(p)&&px(p.lon)>=0&&px(p.lon)<=100&&py(p.lat)>=0&&py(p.lat)<=100;
function setView(id,move=true){if(!views().some(v=>v.id===id)||id===part().id)return;state.view=id;showResource();picture();draw();if(move)fit()}
// Turns to the other part when everything that was picked is there.
function turnTo(list){if(views().length>1&&list.length&&!list.some(m=>onMap(m)))setView(partOf(list[0]).id)}
function drawViews(){
  const list=views(),box=$("views");box.hidden=list.length<2||!current()?.linked;if(box.hidden)return;
  if(box.childElementCount!==list.length)box.replaceChildren(...list.map(v=>{const b=el("button",{type:"button",textContent:v.name});b.dataset.view=v.id;b.onclick=()=>setView(v.id);return b}));
  for(const b of box.children)b.setAttribute("aria-pressed",String(b.dataset.view===part().id));
}
function picture(){
  const s=current(),v=part(),show=!!s?.mapImage&&(!v.id||!!v.image);
  $("picture").style.backgroundImage=show?`url("api/map-image?server=${encodeURIComponent(state.server)}&v=${encodeURIComponent(v.image||s.mapImage)}${v.id?`&view=${encodeURIComponent(v.id)}`:""}")`:"none";$("world").dataset.art=show?"yes":"no";
}

/* ---------- what a marker is ---------- */
const title=m=>m.resourceType||m.noteName||m.name||LABEL[m.category];
const hasDifficulty=c=>c==="missions"||c==="outposts";
const NEST={egg:"Nest with an egg",nest:"Nest here, no egg right now",empty:"Possible nest spot, empty right now"};
function about(m){
  if(m.category==="dams")return "";
  if(m.category==="spawns")return m.scope==="cave"?"Can spawn in this area, in a cave":"Can spawn in this area";
  if(m.category==="lootspots"||m.state==="spot")return "Can appear here, not here right now";
  if(m.state==="here")return hasDifficulty(m.category)?[m.category==="missions"?"Mission reward":"Outpost reward",m.detail].filter(Boolean).join(", "):"This kind of crate is here now";
  if(m.category==="resources")return m.count===1?"1 node here":`About ${m.count.toLocaleString()} nodes around here`;
  if(m.category==="drops"||m.category==="outposts")return m.detail||"";
  const parts=[m.category==="nests"?(NEST[m.state]||"Active now"):m.category==="terminals"?"Transfer items, creatures and survivors":m.category==="watchtowers"?(m.obtained?"Unlocked":"Not unlocked yet"):m.category==="notes"?(/dossier/i.test(m.detail||m.noteName||"")?"Creature dossier":m.scope==="boss"?"Boss arena note":"Explorer note"):LABEL[m.category].replace(/s$/,"")];
  if(m.detail&&!/dossier/i.test(m.detail))parts.push(m.detail);
  if(m.scope==="cave")parts.push("in a cave or under cover");
  return parts.join(", ");
}
// Greyed out: notes that were found and empty nests, but watchtowers that are still locked. Unlocked watchtowers light up.
const dim=m=>m.category==="watchtowers"?!m.obtained:!!m.obtained||m.state==="empty"||m.state==="spot";
function shape(m,size){const s=el("img",{class:"ico",src:`art/icons/${m.icon||"map-icon"}.webp`,alt:"",draggable:false});
  if(m.icon==="obelisk"){s.classList.add("beacon");const c=/^(red|green|blue|purple|tek)\b/i.exec(m.name||"")?.[1].toLowerCase();if(c&&m.category==="terminals")s.dataset.beam=c}
  if(size)s.style.setProperty("--size",size+"px");return s}
function away(m){
  if(!state.you)return null;
  if(views().length>1&&partOf(m)!==partOf(state.you))return {d:1000+Math.hypot(m.lon-state.you.lon,m.lat-state.you.lat),text:`On the other map: ${partOf(m).name}`};
  if(m.category==="spawns"&&state.you.lon>=m.left&&state.you.lon<=m.left+m.width&&state.you.lat>=m.top&&state.you.lat<=m.top+m.height)return {d:0,text:"You are inside it"};
  const dx=m.lon-state.you.lon,dy=m.lat-state.you.lat,d=Math.hypot(dx,dy);if(d<.3)return {d,text:"You are here"};
  const way=["east","south-east","south","south-west","west","north-west","north","north-east"][Math.round(((Math.atan2(dy,dx)*180/Math.PI+360)%360)/45)%8];
  return {d,text:`${fixed(d)} ${way} of you`};
}

/* ---------- filtering ---------- */
const wildTab=()=>state.tab==="creatures"&&!!state.data.enabled.spawns;
const itemTab=()=>state.tab==="items"&&!!state.data.itemsReady;
const resTab=()=>!listTab()&&state.layer==="resources";
const scanTab=()=>state.tab==="scanner"&&state.data.enabled.resources===true;
const listTab=()=>wildTab()||itemTab()||scanTab();
const shows=c=>!listTab()&&(state.layer==="all"||state.layer===c);
function visible(){
  if(wildTab())return state.areas;
  if(itemTab())return state.places;
  if(scanTab())return [];
  const q=state.query.toLowerCase();
  if(resTab())return state.pins;
  return state.data.markers.filter(m=>state.data.enabled[m.category]&&shows(m.category)).filter(m=>{
    if(q&&!`${title(m)} ${m.detail||""} ${LABEL[m.category]}`.toLowerCase().includes(q))return false;
    if(m.category==="watchtowers"&&state.towers==="locked"&&m.obtained)return false;
    if(m.category==="nests"&&state.nests!=="all"&&(state.nests==="egg"?m.state!=="egg":m.state==="empty"))return false;
    if(hasDifficulty(m.category)&&state.difficulty!=="all"&&(m.difficulty||"none")!==state.difficulty)return false;
    if(m.category==="notes"&&state.scope!=="all")return state.scope==="unobtained"?!m.obtained:m.scope===state.scope;
    return true;
  });
}
const find=id=>itemTab()&&state.places.find(m=>m.id===id)||state.data.markers.find(m=>m.id===id)||state.areas.find(m=>m.id===id)||state.places.find(m=>m.id===id)||state.pins.find(m=>m.id===id)||(state.chosenMarker?.id===id?state.chosenMarker:null);

/* ---------- drawing ---------- */
function drawLayers(){
  const counts={all:0};for(const m of state.data.markers)if(state.data.enabled[m.category]&&m.state!=="spot"){counts[m.category]=(counts[m.category]||0)+1;counts.all++}
  const spots=state.data.enabled.nests?state.data.markers.filter(m=>m.state==="empty").length:0; // 1/5 = one nest now, five places where one can appear
  const types=state.data.resourceTypes||[];counts.resources=types.length; // kinds of resource, not nodes
  const slid=$("layers").scrollLeft;
  $("layers").replaceChildren(...LAYERS.filter(([k])=>k==="all"||(["nests","watchtowers","terminals"].includes(k)?state.data.enabled[k]:state.data.enabled[k]!==false)).map(([k,name,icon])=>{
    const b=el("button",{class:"layer",type:"button"},shape({icon}),el("span",{textContent:name}),k==="all"?null:el("i",{textContent:k==="nests"&&spots?`${counts.nests-spots}/${counts.nests}`:counts[k]||0}));
    b.setAttribute("aria-pressed",String(state.layer===k));
    b.onclick=()=>{state.layer=k;if(state.chosenMarker&&(k==="all"?state.chosenMarker.category==="resources":state.chosenMarker.category!==k))state.chosen=state.chosenMarker=null;draw()};
    return b;
  }));
  $("layers").scrollLeft=slid;
  const wild=listTab(),beasts=wildTab(),items=itemTab();const scans=state.data.enabled.resources===true;$("tabs").hidden=!state.data.enabled.spawns&&!state.data.itemsReady&&!scans;$("tabs").children[3].hidden=!scans;$("search").closest("label").hidden=scanTab();$("tabs").children[1].hidden=!state.data.enabled.spawns;$("tabs").children[2].hidden=!state.data.itemsReady;$("layers").hidden=wild;$("itemField").hidden=!items;const mods=(state.data.spawnTypes||[]).some(t=>t.mod);if(!mods)state.creatureScope=$("creatureScope").value="all";$("creatureField").hidden=!beasts||!mods;
  for(const b of $("tabs").children)b.setAttribute("aria-pressed",String(b.dataset.tab===(items?"items":beasts?"creatures":scanTab()?"scanner":"map")));
  $("search").placeholder=$("searchLabel").textContent=items?"Search items, such as rex saddle":beasts?"Search creatures":resTab()?"Search resources":"Search locations";
  drawDifficulty();
  $("nestField").hidden=wild||state.layer!=="nests"||!state.data.markers.some(m=>m.category==="nests"&&m.state);
  if($("nestField").hidden)state.nests=$("nestScope").value="all";
  $("towerField").hidden=!state.data.enabled.watchtowers||state.layer!=="watchtowers"||wild;
  $("noteField").hidden=state.data.enabled.notes===false||!shows("notes");
}
function drawDifficulty(){
  const all=state.data.markers.filter(m=>hasDifficulty(m.category)&&state.data.enabled[m.category]),missions=all.filter(m=>shows(m.category)),levels=[["easy","Gamma"],["medium","Beta"],["hard","Alpha"]];
  const any=missions.some(m=>m.difficulty);if(!all.some(m=>m.difficulty))state.difficulty="all";
  $("difficultyField").hidden=!any;
  const options=levels.map(([k,name])=>{return [k,`${name} (${missions.filter(m=>m.difficulty===k).length})`]});
  const none=missions.filter(m=>!m.difficulty).length;if(none||state.difficulty==="none")options.push(["none",`No set difficulty (${none})`]);
  $("difficulty").replaceChildren(el("option",{value:"all",textContent:"All difficulties"}),...options.map(([value,textContent])=>el("option",{value,textContent})));
  $("difficulty").value=state.difficulty;
}
// The place the game server is scanning for resources right now. It has its own element, so it glides from place to place.
function drawScanner(){
  const s=state.scanner,box=$("scanner"),show=!!s&&!!current()?.linked&&scanTab();box.hidden=!show||px(s.lon)<0||px(s.lon)>100||py(s.lat)<0||py(s.lat)>100;if(box.hidden)return;
  Object.assign(box.style,{left:px(s.lon)+"%",top:py(s.lat)+"%",width:100*s.size/part().width+"%",height:100*s.size/part().height+"%"});box.classList.toggle("paused",s.paused);box.dataset.edge=px(s.lon)<15?"left":px(s.lon)>85?"right":"";
  $("scannerText").textContent=s.paused?`Scan paused at ${s.percent}%`:`Scanning ${s.percent}%`;
}
function drawScanPanel(){
  const s=state.scanner,n=(state.data.resourceTypes||[]).length,rows=[],row=(name,value)=>rows.push(el("dt",{textContent:name}),el("dd",{textContent:value}));
  $("list").dataset.kind="scanner";$("count").textContent=!current()?.linked?"":s?s.paused?"Paused while players are online":"Scanning the map for resources":"No scan is running";
  $("handleText").textContent=document.body.dataset.sheet==="open"?"Show map":s?`Scan ${s.paused?"paused at ":""}${s.percent}%`:"No scan is running";
  if(!current()?.linked){$("list").replaceChildren();return}
  if(s)row("Position",`${fixed(s.lat)}, ${fixed(s.lon)}`);row(s?"Resources so far":"Resources found",String(n));
  const bar=el("progress",{max:100,value:s?.percent||0});bar.setAttribute("aria-label","Map scanned");
  $("list").replaceChildren(el("div",{class:`scanPanel${s?.paused?" paused":""}`},...(s?[el("b",{textContent:`${s.percent}%`}),bar]:[]),el("dl",{},...rows),el("p",{textContent:s?.paused?"It goes on when the server is empty again.":s?"The square on the map is the area being scanned now.":"The game server scans the map once after each start, while nobody is online."})));
}
function draw(){
  drawLayers();drawViews();drawScanner();
  const list=visible(),shown=list.filter(onMap),frag=document.createDocumentFragment(),zones=document.createDocumentFragment(),spots=new Map();
  for(const m of shown){
    if(m.category==="spawns"){
      const z=el("button",{class:`zone${m.scope==="cave"?" cave":""}${state.track?.markerId===m.id?" tracked":""}`,type:"button",title:`${m.name} spawn area`});
      z.setAttribute("aria-label",`${m.name} spawn area, latitude ${fixed(m.lat)}, longitude ${fixed(m.lon)}`);if(state.chosen===m.id)z.setAttribute("aria-current","true");
      Object.assign(z.style,{left:px(m.left+m.width/2)+"%",top:py(m.top+m.height/2)+"%",width:100*m.width/part().width+"%",height:100*m.height/part().height+"%"});z.dataset.id=m.id;zones.append(z);continue;
    }
    const size=m.category==="resources"?26:m.category==="notes"?32:m.icon==="obelisk"?42:36,spot=`${m.lat},${m.lon}`,nth=spots.get(spot)||0;spots.set(spot,nth+1);
    const b=el("button",{class:`pin${dim(m)?" found":""}${state.track?.markerId===m.id?" tracked":""}`,type:"button",title:title(m)},shape(m,size));
    b.setAttribute("aria-label",`${title(m)}, latitude ${fixed(m.lat)}, longitude ${fixed(m.lon)}`);
    if(state.chosen===m.id)b.setAttribute("aria-current","true");
    b.style.left=px(m.lon)+"%";b.style.top=py(m.lat)+"%";if(nth)b.style.marginLeft=nth*16+"px"; // side by side when one node gives several things
    b.dataset.id=m.id;frag.append(b);
  }
  if(resTab()&&heatMap())zones.append(heatMap());
  $("pins").replaceChildren(frag);$("areas").replaceChildren(zones);
  drawList(list);drawOverlay();drawCard();
  const linked=current()?.linked;
  $("empty").hidden=!linked||scanTab()||list.length>0||!state.data.generatedAt&&!!current().mapImage&&!listTab()&&!resTab()&&state.layer==="all"&&!state.query||!!state.you&&!listTab()&&!resTab()&&(state.layer==="all"||state.data.markers.some(m=>m.category===state.layer));
  $("empty").textContent=itemTab()?itemMessage():wildTab()?wildMessage():resTab()?resourceMessage():state.query&&state.layer==="all"&&resourceRows().length?`"${state.query}" matches a resource. Open Resources to see where it is.`:state.query?`Nothing matches "${state.query}".`:(state.layer==="loot"||state.layer==="drops")&&state.data.generatedAt&&Date.now()-Date.parse(state.data.generatedAt)>90000?`The game server is offline. ${state.layer==="drops"?"Orbital supply drops":"Supply crates"} show again when it is running.`:!state.data.generatedAt?"Waiting for the game server to send its locations.":state.layer!=="all"&&!state.data.markers.some(m=>m.category===state.layer)?`No ${(LABEL[state.layer]||"locations").toLowerCase()} from the game server yet. This page updates by itself.`:"Nothing to show. Choose another category.";
}
// The heat map arrives as 128 x 128 strengths and is drawn once as one small picture that the browser stretches over the map.
let heatDone=null;
function heatMap(){
  if(!state.heat)return null;if(heatDone?.from===state.heat)return heatDone.canvas;
  const size=Math.sqrt(state.heat.length),canvas=el("canvas",{class:"heat",width:size,height:size}),c=canvas.getContext("2d"),img=c.createImageData(size,size);
  for(let i=0;i<state.heat.length;i++){
    const v=parseInt(state.heat[i],36)/35; // yellow where there is some, red where there is most
    img.data.set([255,Math.round(215-165*v),Math.round(70-30*v),v<.15?v/.15*50:50+(v-.15)/.85*125],i*4);
  }
  c.putImageData(img,0,0);heatDone={from:state.heat,canvas};return canvas;
}
/* ---------- resources ---------- */
function resourceRows(){const q=state.query.toLowerCase();return (state.data.resourceTypes||[]).filter(t=>!q||t.name.toLowerCase().includes(q))}
function resourceMessage(){
  if(!(state.data.resourceTypes||[]).length)return state.data.resourcesScanning?"The game server is scanning the map for resources.":"The game server has not sent any resources yet.";
  return !state.resource?"Choose a resource to see where it can be found.":"Loading areas.";
}
let resourceKey="";
function drawResources(){
  const rows=resourceRows(),key=JSON.stringify([rows.map(t=>t.name+t.icon),state.resource,state.server,state.pins.length]);
  $("count").textContent=!current()?.linked?"":`${rows.length} resource${rows.length===1?"":"s"} ${state.data.resourcesScanning?`so far, the game is still scanning${state.data.resourcesPercent===null||state.data.resourcesPercent===undefined?"":` (${state.data.resourcesPercent}% of the map)`} and adds more as it goes`:"on this map"}`;
  $("handleText").textContent=document.body.dataset.sheet==="open"?"Show map":state.resource||"Choose a resource";
  if(key===resourceKey&&$("list").dataset.kind==="resources")return;
  resourceKey=key;const top=$("list").dataset.kind==="resources"?$("list").scrollTop:0;$("list").dataset.kind="resources";
  $("list").replaceChildren(...rows.map(t=>{
    const on=t.name===state.resource,b=el("button",{class:"row creature",type:"button"},shape({icon:t.icon}),el("b",{textContent:t.name}),el("span",{textContent:""}),on&&state.pins.length?el("small",{textContent:"Red means more of it, pins mark the best spots"}):null);
    b.dataset.resource=t.name;b.setAttribute("aria-pressed",String(on));return b;
  }));
  $("list").scrollTop=top;
}
async function pickResource(name){
  state.resource=name===state.resource?"":name;state.resourceViews={};showResource();state.chosen=state.chosenMarker=null;draw();
  try{await loadResource()}catch(e){toast(e.message)}
  if(narrow()&&state.resource)sheet(false);
  turnTo(Object.values(state.resourceViews).flatMap(v=>v.spots));draw();if(state.pins.length)fit();
}
const here=name=>(state.data.spawnTypes||[]).find(t=>t.name===name);
const areaCount=n=>`${n} area${n===1?"":"s"}`;
function wildMessage(){
  if(state.data.spawnsScanning)return "The game server is looking for spawn areas.";
  if(!(state.data.spawnTypes||[]).length)return "The game server has not sent any spawn areas yet.";
  return !state.creature?"Choose a creature to see where it can be found.":here(state.creature)?"Loading areas.":`${state.creature} has no spawn area on this map.`;
}
// Only creatures that the game server says can spawn on this map.
function creatureRows(){
  const q=state.query.toLowerCase();
  return (state.data.spawnTypes||[]).filter(t=>(!q||t.name.toLowerCase().includes(q))&&(state.creatureScope==="all"||t.mod));
}
let creatureKey="";
function drawCreatures(){
  const rows=creatureRows(),key=JSON.stringify([rows,state.creature,state.server]);
  $("count").textContent=!current()?.linked?"":`${rows.length} ${state.creatureScope==="mod"?"mod ":""}creature${rows.length===1?"":"s"} on this map`;
  $("handleText").textContent=document.body.dataset.sheet==="open"?"Show map":state.creature?`${state.creature}, ${areaCount(state.areas.length)}`:"Choose a creature";
  if(key===creatureKey&&$("list").dataset.kind==="creatures")return; // keeps the scroll position and focus
  creatureKey=key;const top=$("list").dataset.kind==="creatures"?$("list").scrollTop:0;$("list").dataset.kind="creatures";
  $("list").replaceChildren(...rows.map(t=>{
    const b=el("button",{class:"row creature",type:"button"},shape({icon:"footprint"}),el("b",{textContent:t.name}),el("span",{textContent:areaCount(t.count)}),t.mod?el("small",{textContent:"Mod creature"}):null);
    b.dataset.creature=t.name;b.setAttribute("aria-pressed",String(t.name===state.creature));return b;
  }));
  $("list").scrollTop=top;
}
async function pickCreature(name){
  state.creature=name===state.creature?"":name;state.areas=[];state.chosen=state.chosenMarker=null;draw();
  try{await loadAreas()}catch(e){toast(e.message)}
  if(narrow()&&state.creature)sheet(false);
  draw();if(state.areas.length)showAreas(state.areas);
}
/* ---------- item finder ---------- */
const placeCount=n=>`${n} place${n===1?"":"s"}`;
function itemMessage(){return !state.item?"Search for an item and pick it to see where it can be found.":state.itemOther.length?`${state.item} comes from: ${state.itemOther.slice(0,6).join("; ")}. The map does not show where those are yet.`:"Looking for places."}
function nowText(){
  const here=state.places.filter(m=>m.state==="here").length,spots=state.places.length-here;
  return [here?`${here} on the map now`:"",spots?`${spots} faded pin${spots===1?"":"s"} where one can appear`:"",state.itemOther.length?`${state.places.length?"also from":"from"} ${state.itemOther.slice(0,8).join("; ")}`:""].filter(Boolean).join(", ");
}
let itemKey="";
function drawItems(){
  const key=JSON.stringify([state.items,state.item,state.server,state.places.length,state.itemOther]),n=state.itemTotal;
  $("count").textContent=!current()?.linked?"":n>state.items.length?`First ${state.items.length} of ${n} items, search to narrow it down`:`${n} item${n===1?"":"s"}`;
  $("handleText").textContent=document.body.dataset.sheet==="open"?"Show map":state.item?`${state.item}, ${placeCount(state.places.length)}`:"Find an item";
  if(key===itemKey&&$("list").dataset.kind==="items")return;
  itemKey=key;const top=$("list").dataset.kind==="items"?$("list").scrollTop:0;$("list").dataset.kind="items";
  $("list").replaceChildren(...state.items.map(t=>{
    const on=t.name===state.item,from=[t.crates?`${t.crates} kind${t.crates===1?"":"s"} of crate`:"",t.missions?`${t.missions} mission${t.missions===1?"":"s"}`:""].filter(Boolean).join(", ");
    const b=el("button",{class:"row creature item",type:"button"},shape({icon:t.icon}),el("b",{textContent:t.name}),el("span",{textContent:on?placeCount(state.places.length):""}),el("small",{textContent:on?nowText()||from:from}));
    b.dataset.item=t.name;b.setAttribute("aria-pressed",String(on));return b;
  }));
  $("list").scrollTop=top;
}
async function loadItems(){
  if(!current()?.linked||!itemTab())return;const server=state.server,q=state.query,type=state.itemType;
  const x=await api(`items?server=${encodeURIComponent(server)}&q=${encodeURIComponent(q)}&type=${type}`);if(server===state.server&&q===state.query&&type===state.itemType){state.items=x.items;state.itemTotal=x.total}
}
async function loadPlaces(){
  const server=state.server,name=state.item;if(!current()?.linked||!name){state.places=[];state.itemOther=[];return}
  const x=await api(`item?server=${encodeURIComponent(server)}&name=${encodeURIComponent(name)}`).catch(e=>{if(e.status===404)return {places:[],other:[]};throw e});if(server===state.server&&name===state.item){state.places=x.places;state.itemOther=x.other}
}
async function pickItem(name){
  state.item=name===state.item?"":name;state.places=[];state.itemOther=[];state.chosen=state.chosenMarker=null;draw();
  try{await loadPlaces()}catch(e){toast(e.message)}
  if(narrow()&&state.places.length)sheet(false);
  turnTo(state.places);draw();if(state.places.length)fit();
}
let itemTimer;function searchItems(){clearTimeout(itemTimer);itemTimer=setTimeout(async()=>{try{await loadItems();draw();$("list").scrollTop=0}catch(e){toast(e.message)}},200)}
function setTab(tab){
  state.tab=tab;memory.set("tab",tab);state.query=$("search").value="";state.chosen=state.chosenMarker=null;draw();$("list").scrollTop=0;if(itemTab())searchItems();
}
function drawList(list){
  if(wildTab()){drawCreatures();return}
  if(itemTab()){drawItems();return}
  if(scanTab()){drawScanPanel();return}
  if(resTab()){drawResources();return}
  $("list").dataset.kind="places";
  const rows=list.map(m=>({m,a:away(m)}));
  rows.sort((x,y)=>x.a&&y.a?x.a.d-y.a.d:title(x.m).localeCompare(title(y.m),undefined,{numeric:true}));
  const shown=rows.slice(0,200);
  $("count").textContent=!current()?.linked?"":rows.length>shown.length?`${state.you?"Nearest":"First"} ${shown.length} of ${rows.length} locations`:`${rows.length} location${rows.length===1?"":"s"}${state.you&&rows.length>1?", nearest first":""}`;
  $("handleText").textContent=document.body.dataset.sheet==="open"?"Show map":`Show ${rows.length} location${rows.length===1?"":"s"}`;
  const top=$("list").scrollTop;
  $("list").replaceChildren(...shown.map(({m,a})=>{
    const b=el("button",{class:`row${dim(m)?" found":""}`,type:"button"},shape(m),el("b",{textContent:title(m)}),el("span",{class:"gps",textContent:`${fixed(m.lat)}, ${fixed(m.lon)}`}),el("small",{textContent:[m.obtained&&m.category==="notes"?"Found":about(m),a?.text||(views().length>1&&!inView(m)?partOf(m).name:"")].filter(Boolean).join(", ")}));
    b.dataset.id=m.id;if(state.chosen===m.id)b.setAttribute("aria-current","true");return b;
  }));
  $("list").scrollTop=top;
}
function drawOverlay(){
  const o=$("overlay"),t=state.track,line=$("routeLine");o.replaceChildren();
  const you=state.you&&onMap(state.you);
  if(t&&onMap(t)&&!document.querySelector(".pin.tracked,.zone.tracked")){const e=el("div",{class:"target"});e.style.left=px(t.lon)+"%";e.style.top=py(t.lat)+"%";o.append(e)}
  if(you){const e=el("div",{class:"you"},el("span",{textContent:"You"}));e.style.left=px(state.you.lon)+"%";e.style.top=py(state.you.lat)+"%";o.append(e)}
  $("findMe").hidden=!state.you;
  $("route").style.display=t&&you&&onMap(t)?"":"none";
  if(t&&you)for(const [k,v] of Object.entries({x1:px(state.you.lon),y1:py(state.you.lat),x2:px(t.lon),y2:py(t.lat)}))line.setAttribute(k,v);
  $("tracking").hidden=!t;
  if(t){$("trackingTitle").textContent=t.title;$("trackingInfo").textContent=!t.sent?(state.online?"Sending to the game":"Waiting for you to be in game"):away(t)?.text||"Shown in game"}
}
function drawCard(){
  const m=state.chosen&&find(state.chosen),c=$("card");
  document.body.dataset.card=m?"open":"";c.hidden=!m;if(!m){c.replaceChildren();return}
  state.chosenMarker=m;
  const tracked=state.track?.markerId===m.id,track=el("button",{class:tracked?"secondary":"primary",type:"button"},svg(tracked?"close":"track"),tracked?"Stop tracking":"Track in game");
  track.disabled=state.busy||!tracked&&!state.trackSupported;track.onclick=()=>setTrack(tracked?null:m);
  const copy=el("button",{class:"iconButton",type:"button"},svg("copy"));copy.setAttribute("aria-label","Copy coordinates");
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(`${fixed(m.lat)}, ${fixed(m.lon)}`);toast("Coordinates copied")}catch{toast(`${fixed(m.lat)}, ${fixed(m.lon)}`)}};
  const close=el("button",{class:"iconButton",type:"button"},svg("close"));close.setAttribute("aria-label","Close");close.onclick=()=>choose(null);
  const actions=el("div",{class:"actions"},track);
  if(m.category==="notes"){const b=el("button",{class:"secondary",type:"button"},m.obtained?"Mark not found":"Mark found");b.onclick=async()=>{b.disabled=true;try{const r=await post("notes/progress",{server:state.server,markerId:m.id,obtained:!m.obtained});m.obtained=r.obtained;draw()}catch(e){toast(e.message);b.disabled=false}};actions.append(b)}
  const a=away(m);
  c.replaceChildren(
    el("div",{class:"cardHead"},shape(m),el("div",{},el("h2",{textContent:title(m)}),el("p",{textContent:about(m)+(m.obtained&&m.category==="notes"?", found":"")})),close),
    el("div",{class:"coords"},el("div",{},el("small",{textContent:"Latitude"}),fixed(m.lat)),el("div",{},el("small",{textContent:"Longitude"}),fixed(m.lon)),copy),
    el("p",{class:"away",textContent:a?a.text:"Join the server to see how far away this is."}),actions,
    el("p",{class:"message",textContent:tracked||state.trackSupported?"":state.online?"This server's mod does not support tracking yet.":"Tracking works while the game server is running."}));
}

/* ---------- choosing and tracking ---------- */
function choose(id,{centre=false}={}){
  state.chosen=id;if(!id)state.chosenMarker=null;
  for(const e of document.querySelectorAll("[data-id]"))e.dataset.id===id?e.setAttribute("aria-current","true"):e.removeAttribute("aria-current");
  if(id&&narrow())sheet(false);
  drawCard();
  const m=id&&find(id);if(m&&centre)goTo(m);
  if(id&&!narrow())document.querySelector(".row[aria-current]")?.scrollIntoView({block:"nearest"});
}
async function setTrack(m){
  state.busy=true;drawCard();
  try{apply(await post("track",m?{server:state.server,markerId:m.id,resourceType:m.category==="resources"?m.resourceType:"",creature:m.category==="spawns"?m.name:"",item:m.category==="lootspots"||m.state==="here"?state.item:""}:{server:state.server,markerId:null}));if(!m)toast("Stopped tracking")}
  catch(e){toast(e.message)}
  state.busy=false;draw();quick=Date.now()+20000;schedule(1500);
}
function apply(x){
  const was=state.track;state.track=x.tracking||null;state.trackSupported=!!x.supported;
  if(state.track?.sent&&was&&!was.sent)toast(`${state.track.title} is now marked in game`);
  if(x.arrived&&x.arrived.at!==state.arrivedAt){state.arrivedAt=x.arrived.at;toast(`You reached ${x.arrived.title}`)}
}

/* ---------- map movement ---------- */
const view={scale:1,x:0,y:0,base:0};
const narrow=()=>matchMedia("(max-width:860px)").matches;
function area(){const r=$("map").getBoundingClientRect();return {w:r.width,h:r.height,left:r.left,top:r.top,bottom:narrow()?(document.body.dataset.card==="open"?250:118):0}}
function layout(){
  const a=area(),h=a.h-a.bottom,size=view.base*view.scale;
  const clamp=(v,size,room)=>size<=room?(room-size)/2:Math.min(0+40,Math.max(room-size-40,v));
  view.x=clamp(view.x,size,a.w);view.y=clamp(view.y,size,h);
  const w=$("world");w.style.width=w.style.height=size+"px";w.style.transform=`translate(${view.x}px,${view.y}px)`;
  w.style.setProperty("--k",Math.min(1,Math.max(.62,size/900)).toFixed(2));
  const v=part(),per=size/v.width,step=[10,5,2,1,.5].find(s=>per*s<150)||.5,fine=per*step<46?step*2:step,off=from=>-(((from%fine)+fine)%fine)*per+"px";
  $("grid").style.backgroundSize=`${fine*per}px ${fine*per}px`;$("grid").style.backgroundPosition=`${off(v.left)} ${off(v.top)}`;
  const ticks=(pos,room,axis,from,span)=>{const out=[];for(let g=(Math.floor(from/fine+1e-9)+1)*fine;g<from+span-1e-9;g+=fine){const p=pos+(g-from)*size/span;if(p<30||p>room-14)continue;const s=el("span",{textContent:Number(g.toFixed(1))});s.style[axis]=p+"px";out.push(s)}return out};
  $("rulerX").replaceChildren(...ticks(view.x,a.w,"left",v.left,v.width));$("rulerY").replaceChildren(...ticks(view.y,a.h,"top",v.top,v.height));
}
function fit(){const a=area();view.base=Math.max(220,Math.min(a.w-(narrow()?16:60),a.h-a.bottom-(narrow()?40:60)));view.scale=1;view.x=view.y=0;layout();if(narrow())view.y=Math.max(view.y,24),$("world").style.transform=`translate(${view.x}px,${view.y}px)`}
function zoom(factor,cx,cy){const a=area(),next=Math.min(14,Math.max(1,view.scale*factor)),k=next/view.scale;cx??=a.w/2;cy??=(a.h-a.bottom)/2;view.x=cx-(cx-view.x)*k;view.y=cy-(cy-view.y)*k;view.scale=next;layout()}
function showAreas(list){ // the whole map, or closer when every area is in one part of it
  turnTo(list);list=list.filter(onMap);if(!list.length){fit();return}
  const x1=Math.min(...list.map(m=>m.left)),x2=Math.max(...list.map(m=>m.left+m.width)),y1=Math.min(...list.map(m=>m.top)),y2=Math.max(...list.map(m=>m.top+m.height));
  fit();const v=part(),k=Math.min(5,75/Math.max(100*(x2-x1)/v.width,100*(y2-y1)/v.height,1));if(k>1.3){view.scale=k;goTo({lon:(x1+x2)/2,lat:(y1+y2)/2},k)}
}
function goTo(p,min=2.5){if(views().length>1&&!inView(p))setView(partOf(p).id,false);const a=area();view.scale=Math.max(view.scale,min);const s=view.base*view.scale;view.x=a.w/2-s*px(p.lon)/100;view.y=(a.h-a.bottom)/2-s*py(p.lat)/100;layout()}
{
  const map=$("map"),touches=new Map();let moved=0,pinch=0;
  map.addEventListener("pointerdown",e=>{if(e.button)return;touches.set(e.pointerId,[e.clientX,e.clientY]);moved=0;pinch=0});
  addEventListener("pointermove",e=>{
    const last=touches.get(e.pointerId);if(!last)return;const dx=e.clientX-last[0],dy=e.clientY-last[1];touches.set(e.pointerId,[e.clientX,e.clientY]);
    moved+=Math.abs(dx)+Math.abs(dy);if(moved<5&&touches.size===1)return;
    if(touches.size===1){view.x+=dx;view.y+=dy;layout();return}
    const [p,q]=[...touches.values()],d=Math.hypot(p[0]-q[0],p[1]-q[1]),a=area();view.x+=dx/2;view.y+=dy/2;
    if(pinch)zoom(d/pinch,(p[0]+q[0])/2-a.left,(p[1]+q[1])/2-a.top);else layout();pinch=d;
  });
  const end=e=>{touches.delete(e.pointerId);pinch=0};addEventListener("pointerup",end);addEventListener("pointercancel",end);
  map.addEventListener("click",e=>{if(moved>8){moved=0;return}const pin=e.target.closest(".pin,.zone");if(pin)choose(pin.dataset.id);else if(state.chosen)choose(null)});
  map.addEventListener("wheel",e=>{e.preventDefault();const a=area();zoom(Math.exp(-e.deltaY*(e.ctrlKey?.01:.0018)),e.clientX-a.left,e.clientY-a.top)},{passive:false});
  map.addEventListener("dblclick",e=>{if(e.target.closest(".pin"))return;const a=area();zoom(1.8,e.clientX-a.left,e.clientY-a.top)});
  map.addEventListener("keydown",e=>{const k={ArrowLeft:[60,0],ArrowRight:[-60,0],ArrowUp:[0,60],ArrowDown:[0,-60]}[e.key];if(k){view.x+=k[0];view.y+=k[1];layout();e.preventDefault()}else if(e.key==="+"||e.key==="=")zoom(1.4);else if(e.key==="-")zoom(1/1.4);else if(e.key==="0")fit()});
}
addEventListener("keydown",e=>{if(e.key==="Escape"&&state.chosen)choose(null)});
let lastWidth=0;new ResizeObserver(()=>{const w=$("map").clientWidth;if(Math.abs(w-lastWidth)>1||!view.base){lastWidth=w;fit()}else layout()}).observe($("map"));

/* ---------- bottom sheet (phones) ---------- */
function sheet(open){document.body.dataset.sheet=open?"open":"peek";$("handle").setAttribute("aria-expanded",String(open));drawList(visible())}
{
  const h=$("handle");let from=null;
  h.onclick=()=>{if(from!=="dragged")sheet(document.body.dataset.sheet!=="open");from=null};
  h.addEventListener("pointerdown",e=>{from=e.clientY;h.setPointerCapture(e.pointerId)});
  h.addEventListener("pointermove",e=>{if(typeof from!=="number")return;const d=e.clientY-from;if(Math.abs(d)>30){sheet(d<0);from="dragged"}});
  h.addEventListener("pointerup",()=>{if(typeof from==="number")from=null});
}

/* ---------- talking to the website ---------- */
const current=()=>state.servers.find(s=>s.id===state.server);
function gate(){
  const s=current(),open=!!s&&!s.linked;$("gate").hidden=!open;document.body.dataset.gate=open?"open":"";$("unlink").hidden=!state.servers.some(s=>s.linked);
  if(open)$("gateTitle").textContent=`Link your survivor to ${s.name}`;
}
async function loadServers(){
  const x=await api("servers"),was=JSON.stringify(views());state.servers=x.servers;
  if(!current()){const saved=memory.get("server","");state.server=(state.servers.find(s=>s.id===saved)||state.servers.find(s=>s.linked)||state.servers[0])?.id||""}
  $("server").replaceChildren(...state.servers.map(s=>el("option",{value:s.id,textContent:s.linked?s.name:`${s.name} (not linked)`})));$("server").value=state.server;
  picture();gate();if(was!==JSON.stringify(views()))fit(); // the part of the map on screen has other edges now
}
async function loadMap(){
  if(!current()?.linked)return;const server=state.server,x=await api(`snapshot?server=${encodeURIComponent(server)}`);if(server!==state.server)return;
  state.data=x;if(state.resource&&!x.resourceTypes.some(t=>t.name===state.resource)){state.resource="";state.resourceViews={};showResource()}
}
// The areas of the chosen resource, for the part of the map on screen.
function showResource(){const v=state.resourceViews[part().id||"all"]||state.resourceViews.all;state.heat=v?.heat||"";state.pins=v?.spots||[]}
async function loadResource(){
  const server=state.server,type=state.resource;if(!current()?.linked||!type){state.resourceViews={};showResource();return}
  const x=await api(`resources?server=${encodeURIComponent(server)}&type=${encodeURIComponent(type)}`);if(server===state.server&&type===state.resource){state.resourceViews=x.views||{all:x};showResource()}
}
async function loadAreas(){
  const server=state.server,type=state.creature;if(!current()?.linked||!type){state.areas=[];return}
  const x=await api(`spawns?server=${encodeURIComponent(server)}&type=${encodeURIComponent(type)}`);if(server===state.server&&type===state.creature)state.areas=x.areas;
}
async function loadYou(){
  if(!current()?.linked)return;const server=state.server,x=await api(`position?server=${encodeURIComponent(server)}`);if(server!==state.server)return;
  state.you=x.enabled&&x.position?x.position:null;
  // Follows the player to the part they are in, but leaves the page alone when they pick another one themselves.
  if(state.you&&views().length>1){const at=partOf(state.you).id;if(at!==state.youIn){state.youIn=at;setView(at)}}
state.scanner=x.scanner||null;state.online=!!x.enabled;apply(x);
}
function setStatus(kind,text){$("status").dataset.state=kind;$("statusText").textContent=text}
function showStatus(){
  if(!current()?.linked){setStatus("idle","Not linked");return}
  const age=state.data.generatedAt?(Date.now()-Date.parse(state.data.generatedAt))/1000:Infinity;
  if(age<90)setStatus("live","Live");else if(age===Infinity)setStatus("stale","Waiting for server");
  else setStatus("stale",age<5400?`Updated ${Math.round(age/60)} min ago`:`Updated ${Math.round(age/3600)} h ago`);
}
// Look more often while the game server still has lists to send, so they appear without a page refresh.
const opened=Date.now();
function waiting(){const d=state.data;return !d.generatedAt||d.spawnsScanning||d.resourcesScanning||Date.now()-opened<600000&&(d.enabled.spawns&&!(d.spawnTypes||[]).length||["watchtowers","terminals"].some(c=>d.enabled[c]&&!d.markers.some(m=>m.category===c)))}
let quick=0,nextMap=0,nextServers=0,timer=0,running=false;
function schedule(ms){clearTimeout(timer);timer=setTimeout(refresh,ms)}
async function refresh(force=false){
  if(running){schedule(400);return}
  if(document.hidden&&!force){schedule(5000);return}
  running=true;
  try{
    const now=Date.now();
    if(force===true||now>=nextServers){await loadServers();nextServers=now+(current()?.linked&&current()?.mapImage?300000:15000)}
    if(force===true||now>=nextMap){await loadMap();const scan=state.data.resourceTypes.map(t=>t.name+t.count).join();if(force===true||scan!==state.scan){await loadResource();state.scan=scan}const wild=(state.data.spawnTypes||[]).map(t=>t.name+t.count).join();if(force===true||wild!==state.wild){await loadAreas();state.wild=wild}if(itemTab()){await loadItems();await loadPlaces()}nextMap=now+(waiting()?8000:30000)}
    await loadYou();showStatus();draw();
  }catch(e){if(e.status===403){nextServers=0;state.data.markers=[]}else setStatus("down","Website not reachable")}
  running=false;schedule(Date.now()<quick||state.track&&!state.track.sent?3000:state.scanner&&!state.scanner.paused?4000:10000);
}

$("server").onchange=async()=>{state.server=$("server").value;memory.set("server",state.server);Object.assign(state,{data:{enabled:{},markers:[],resourceTypes:[],generatedAt:null},resource:"",resourceViews:{},heat:"",pins:[],view:"",youIn:"",creature:"",areas:[],item:"",items:[],itemTotal:0,places:[],itemOther:[],chosen:null,chosenMarker:null,you:null,scanner:null,track:null});gate();draw();fit();refresh(true)};
$("gateForm").onsubmit=async e=>{e.preventDefault();$("claim").disabled=true;$("gateMessage").textContent="";
  try{const r=await post("link/claim",{server:state.server,code:$("code").value.trim()});$("code").value="";if(r.server&&r.server!==state.server){await refresh(true);$("server").value=r.server;$("server").onchange()}toast("Survivor linked");await refresh(true);fit()}catch(err){$("gateMessage").textContent=err.message}
  $("claim").disabled=false};
$("unlink").onclick=()=>{$("unlinkMessage").textContent="";$("unlinkBox").showModal()};
$("unlinkNo").onclick=()=>$("unlinkBox").close();
$("unlinkYes").onclick=async()=>{$("unlinkYes").disabled=true;
  try{await post("link/unlink",{});Object.assign(state,{data:{enabled:{},markers:[],resourceTypes:[],generatedAt:null},resource:"",resourceViews:{},heat:"",pins:[],view:"",youIn:"",creature:"",areas:[],item:"",items:[],itemTotal:0,places:[],itemOther:[],chosen:null,chosenMarker:null,you:null,scanner:null,track:null,arrivedAt:0});$("unlinkBox").close();toast("Unlinked");draw();await refresh(true)}
  catch(e){$("unlinkMessage").textContent=e.message}
  $("unlinkYes").disabled=false};
$("code").oninput=e=>{e.target.value=e.target.value.replace(/\D/g,"")};
$("search").oninput=e=>{state.query=e.target.value.trim();if(itemTab())searchItems();draw()};
$("search").onfocus=()=>{if(narrow())sheet(true)};
$("difficulty").onchange=e=>{state.difficulty=e.target.value;draw()};
$("nestScope").onchange=e=>{state.nests=e.target.value;draw()};
$("towerScope").onchange=e=>{state.towers=e.target.value;draw()};
$("scope").onchange=e=>{state.scope=e.target.value;draw()};
$("creatureScope").onchange=e=>{state.creatureScope=e.target.value;draw();$("list").scrollTop=0};
$("itemType").onchange=e=>{state.itemType=e.target.value;searchItems()};
$("tabs").onclick=e=>{const b=e.target.closest("button");if(b)setTab(b.dataset.tab)};
$("list").onclick=e=>{const c=e.target.closest(".creature");if(c){c.dataset.resource?pickResource(c.dataset.resource):c.dataset.item?pickItem(c.dataset.item):pickCreature(c.dataset.creature);return}const r=e.target.closest(".row");if(r)choose(r.dataset.id,{centre:true})};
$("zoomIn").onclick=()=>zoom(1.6);$("zoomOut").onclick=()=>zoom(1/1.6);$("fit").onclick=fit;
$("findMe").onclick=()=>state.you&&goTo(state.you,3);
$("trackingStop").onclick=()=>setTrack(null);
$("trackingShow").onclick=()=>{const t=state.track;if(!t)return;goTo(t);if(find(t.markerId))choose(t.markerId)};
document.addEventListener("visibilitychange",()=>{if(!document.hidden){nextMap=0;refresh()}});
fit();refresh(true);
