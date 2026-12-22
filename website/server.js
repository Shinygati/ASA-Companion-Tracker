"use strict";
const http=require("node:http"),fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),zlib=require("node:zlib");
const modFeed=require("./mod-feed.js"),qr=require("./qr.js"),art=require("./art.js"),{Resources,itemName,shippedMaps}=require("./resources.js"),{Icons,crc}=require("./icons.js"),{Maps}=require("./maps.js"),layers=require("./layers.js"),{Loot}=require("./loot.js"),{Spawns}=require("./spawns.js");
const {load,mapKey,writePrivate}=require("./config.js");
const root=__dirname,cfg=load(root),dataDir=cfg.dataDir;
const ownFile=name=>path.isAbsolute(name)?name:[dataDir,root].map(d=>path.join(d,name)).find(f=>fs.existsSync(f))||path.join(dataDir,name);
const storePath=path.join(dataDir,"server-data.json"),store=fs.existsSync(storePath)?JSON.parse(fs.readFileSync(storePath,"utf8")):{players:{},snapshots:{},sessions:{}};
store.snapshots||={};
for(const s of Object.values(store.snapshots))if(s.source==="mod"&&Array.isArray(s.markers)){s.markers=modFeed.resort(s.markers,s.map);if(s.enabled){s.enabled.dams??=s.enabled.loot;for(const c of ["drops","outposts"])s.enabled[c]??=s.markers.some(m=>m.category===c)}}
store.sessions||={};
store.unlocks||={};
store.tracks||={};
store.towers||={};
const sessions=new Map(Object.entries(store.sessions)),positions=new Map(),linkCodes=new Map(),claimFailures=new Map(),warnedMaps=new Set(),warnedPlayers=new Set(),warnedSecrets=new Set();
const categories=["spawns","missions","outposts","nests","veins","watchtowers","terminals","loot","drops","dams","artifacts","notes","glitches","resources"];
const catalogCategories=new Set(["artifacts","notes","glitches","resources"]);
const catalogs=new Map(),resources=new Resources(dataDir),spawns=new Spawns(dataDir),icons=new Icons(dataDir,art,itemName),maps=new Maps(dataDir,crc),loot=new Loot(dataDir);
// The bounds of the map, for crate spots. They come with every message from the game.
const bounds=new Map();
const OFFLINE=90000; // the page stops saying "Live" after the same time
function markersNow(srv){const raw=store.snapshots[srv.id],list=Array.isArray(raw?.markers)?raw.markers:[];return raw?.source==="mod"&&Date.now()-Date.parse(raw.generatedAt)>OFFLINE?modFeed.withoutCrates(list,raw.map):list}
function itemPlaces(srv,id,name){
  if(srv.enabled?.items===false)return null;
  const raw=store.snapshots[srv.id],on=new Set(Object.entries(raw?.enabled||{}).filter(([,v])=>v).map(([k])=>k));
  return loot.places(srv.id,name,markersNow(srv).filter(m=>on.has(m.category)),bounds.get(srv.id)||srv.mapBounds||resources.get(srv.id).bounds,modFeed.crateKind,modFeed.reachable,areaOf(srv));
}
// Where pictures may be missing, most wanted first: items on someone's screen, resources, then everything in the item finder.
const itemLists=servers=>[...servers.map(s=>looked.get(s.id)).filter(Boolean),...servers.filter(s=>s.enabled?.resources!==false).map(s=>resources.source(s.id)?.items),...servers.filter(s=>s.enabled?.items!==false).map(s=>loot.classes(s.id))];
// Items without a picture that someone looked at in the item finder.
const looked=new Map();
let placesSaved=0;
function wantIcon(srv,cls,name){if(art.known(name))return;const m=looked.get(srv.id)||new Map();looked.set(srv.id,m);m.set(cls+"_C",name);if(m.size>200)m.delete(m.keys().next().value)}
// A player's game draws the icon, so wait until someone is online.
const askIcon=servers=>{const cls=icons.next(itemLists(servers.filter(s=>Object.keys(linkCodes.get(s.id)?.codes||{}).length)));return cls?`I|${cls}~`:""};
// The same goes for the picture of a map that has none.
const askMap=servers=>servers.filter(s=>!s.mapImageFile&&!mapName(s)&&Object.keys(linkCodes.get(s.id)?.codes||{}).length).map(s=>maps.ask(store.snapshots[s.id]?.map||"")).join("");
// Servers with a complete list do not have to look for resources: "N|<map>~". "resourceScan": "always" in the settings turns this off.
const skipScan=servers=>{
  const names=new Set(servers.filter(s=>s.resourceScan!=="always").map(s=>s.enabled?.resources===false?store.snapshots[s.id]?.map:resources.complete(s.id)&&resources.get(s.id).map));
  // A server in a cluster can ask before its first data came in. Its map may be one that comes with a finished list.
  if(servers.length>1&&servers.some(s=>!linkCodes.has(s.id))&&!servers.some(s=>s.resourceScan==="always"))for(const m of shippedMaps)names.add(m).add(m+"_WP");
  return [...names].filter(Boolean).map(m=>`N|${m}~`).join("");
};
for(const srv of cfg.servers){
  if(!srv.catalogFile)continue;
  try{
    const file=ownFile(srv.catalogFile);
    const catalog=JSON.parse(fs.readFileSync(file,"utf8"));
    if(catalog.version!==1||!Array.isArray(catalog.markers)||!catalog.enabled||catalog.markers.some(m=>typeof m.id!=="string"||!catalogCategories.has(m.category)||!Number.isFinite(m.lat)||!Number.isFinite(m.lon)||m.lat<0||m.lat>100||m.lon<0||m.lon>100||(m.category==="notes"&&!String(m.noteName||m.name||"").trim())||(m.category==="resources"&&!String(m.resourceType||"").trim())))throw Error("invalid catalog schema");
    catalogs.set(srv.id,catalog);
  }catch(err){console.warn(`Catalog for ${srv.id} unavailable: ${err.message}`)}
}
function save(){const tmp=storePath+".tmp";fs.writeFileSync(tmp,JSON.stringify(store));fs.renameSync(tmp,storePath)}
function json(res,code,value,req){const plain=Buffer.from(JSON.stringify(value));const gzip=plain.length>1024&&/\bgzip\b/.test(req?.headers["accept-encoding"]||"");const body=gzip?zlib.gzipSync(plain):plain;res.writeHead(code,{"Content-Type":"application/json; charset=utf-8","Content-Length":body.length,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Vary":"Accept-Encoding",...(gzip?{"Content-Encoding":"gzip"}:{})});res.end(body)}
function body(req){return new Promise((resolve,reject)=>{let s="";req.on("data",chunk=>{s+=chunk;if(s.length>5_000_000){reject(Error("Request too large"));req.destroy()}});req.on("end",()=>{try{resolve(JSON.parse(s))}catch{reject(Error("Invalid JSON"))}});req.on("error",reject)})}
function rawBody(req){return new Promise((resolve,reject)=>{let s="";req.setEncoding("utf8");req.on("data",chunk=>{s+=chunk;if(s.length>5_000_000){reject(Error("Request too large"));req.destroy()}});req.on("end",()=>resolve(s));req.on("error",reject)})}
function secretMatches(supplied,srv){if(!srv)return false;const a=Buffer.from(String(supplied)),b=Buffer.from(srv.collectorSecret);return a.length===b.length&&crypto.timingSafeEqual(a,b)}
// A wrong code costs an attempt; a server locks claims for ten minutes after 30 wrong codes, a browser address after 5.
function claimBlocked(key,limit){const f=claimFailures.get(key);if(f&&Date.now()>f.until){claimFailures.delete(key);return false}return !!f&&f.count>=limit}
function claimFailed(key){const f=claimFailures.get(key)||{count:0,until:Date.now()+600000};f.count++;claimFailures.set(key,f)}
function linkSession(session,id,srv){sessions.set(session,id);store.sessions[session]=id;store.players[id]||={registeredAt:new Date().toISOString(),servers:{}};store.players[id].servers||={};store.players[id].servers[srv.id]=true;save()}
function sessionCookie(session){return `dd_session=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${cfg.secureCookies?"; Secure":""}`}
// With proxies in front, the visitor is the entry added by the outermost trusted proxy; anything further left can be faked.
function visitor(req){const list=String(req.headers["x-forwarded-for"]||"").split(",").map(v=>v.trim()).filter(Boolean);return cfg.trustProxy&&list.length?list[Math.max(0,list.length-cfg.trustProxy)]:req.socket.remoteAddress}
function target(id){return cfg.servers.find(s=>s.id===id)}
// Servers that share settings belong together: one link code is enough for all of them.
const group=srv=>cfg.clusters.get(srv.cluster)?.servers.map(m=>m.server)||[srv];
const linked=(id,srv)=>group(srv).some(s=>store.players[id]?.servers?.[s.id]);
function cookie(req){const m=(req.headers.cookie||"").match(/(?:^|;\s*)dd_session=([a-f0-9]{64})(?:;|$)/);return m?.[1]||""}
function eos(req){return sessions.get(cookie(req))||null}
// The map a server runs. Until the game has said so, the settings tell: "the-island" is The Island.
const mapOf=srv=>store.snapshots[srv.id]?.map||resources.get(srv.id).map||"";
const named=srv=>[srv.map,srv.id,srv.name].map(art.map).find(Boolean)||null;
const mapName=srv=>art.map(srv.mapArt)||(mapOf(srv)?art.map(mapOf(srv)):named(srv));
// Genesis is two maps on top of each other. A picture of your own covers the whole GPS, so then the map stays in one piece.
const whole=srv=>!!(srv.mapImageFile||srv.mapArt);
// Mod maps can go on outside their GPS square. Then the page shows all of it.
const areaOf=srv=>!whole(srv)&&!mapName(srv)&&maps.get(mapOf(srv)||srv.map||srv.id)?.area||undefined;
const gpsOf=srv=>srv.mapBounds||bounds.get(srv.id)||resources.get(srv.id).bounds;
const wide=srv=>{const a=areaOf(srv),b=gpsOf(srv);if(!a||!b)return null;const w=b.maxX-b.minX,h=b.maxY-b.minY,v={id:"full",name:"Whole map",image:maps.get(mapOf(srv)||srv.map||srv.id).version,left:100*(a.minX-b.minX)/w,top:100*(a.minY-b.minY)/h,width:100*(a.maxX-a.minX)/w,height:100*(a.maxY-a.minY)/h};return v.width>101||v.height>101?[v]:null};
const viewsOf=srv=>whole(srv)?null:wide(srv)||layers.views(mapOf(srv),srv.mapBounds||bounds.get(srv.id)||resources.get(srv.id).bounds,art.map);
const withIcon=m=>({...m,icon:m.icon||art.icon(m)});
// Official maps that never have a category. Everywhere else its button stays on the page, empty until the game sends something.
const NEVER={dams:m=>m==="ScorchedEarth"||m==="Aberration",watchtowers:m=>m!=="Dragontopia",nests:m=>["TheIsland","TheCenter","Extinction"].includes(m),terminals:m=>m==="Dragontopia"||m==="Genesis"};
// Some places belong to certain maps. Any other map gets the category only after the game has sent one; it then stays in
// "seen" for that map, because a drop or an outpost is not always there.
const ONLY={drops:["extinction","astraeos"],outposts:["lostcolony"]},PARENT={dams:"loot",drops:"loot",outposts:"missions"};
const seen=(raw,map,markers)=>Object.keys(ONLY).filter(c=>markers.some(m=>m.category===c)||raw?.map===map&&raw?.seen?.includes(c));
const listed=(srv,c,map,markers=[],before=[])=>(srv.enabled?.[c]??srv.enabled?.[PARENT[c]])!==false&&(ONLY[c]?[map||srv.map||srv.id,map?"":srv.name].some(n=>ONLY[c].includes(mapKey(n)))||before.includes(c)||markers.some(m=>m.category===c):!(NEVER[c]&&art.map(map)&&NEVER[c](art.map(map)))||markers.some(m=>m.category===c));
function snapshotFor(srv,id){const raw=store.snapshots[srv.id]||{version:2,generatedAt:null,refreshSeconds:300,enabled:{},markers:[]};const catalog=catalogs.get(srv.id);const enabled={};for(const c of categories)enabled[c]=listed(srv,c,raw.map,raw.markers,raw.seen)||catalog?.enabled?.[c]===true;
  const publicMarkers=raw.source==="mod"?markersNow(srv).filter(m=>enabled[m.category]):[];
  const privateMarkers=id&&Array.isArray(raw.playerMarkers?.[id])?raw.playerMarkers[id].filter(m=>enabled[m.category]):[];
  const markers=new Map();for(const m of [...publicMarkers,...(catalog?.markers||[]).filter(m=>enabled[m.category]),...privateMarkers])markers.set(`${m.category}:${m.id}`,m);
  const progress=store.players[id]?.progress?.[srv.id]?.notes||{},unlocked=new Set(store.unlocks[srv.id]?.[id]),towers=new Set(store.towers[srv.id]?.[id]);
  return {version:2,generatedAt:raw.generatedAt,refreshSeconds:raw.refreshSeconds,enabled,markers:[...markers.values()].map(({from,...m})=>m.category==="notes"?{...m,obtained:progress[m.id]===true||unlocked.has(m.noteIndex)}:m.category==="watchtowers"?{...m,obtained:towers.has(m.id)}:m).map(withIcon),resourceTypes:enabled.resources?resources.types(srv.id).map(t=>({...t,icon:art.icon({category:"resources",resourceType:t.name})})):[],resourcesScanning:resources.busy(srv.id),resourcesPercent:resources.percent(srv.id),spawnTypes:enabled.spawns?spawns.types(srv.id):[],spawnsScanning:spawns.scanning(srv.id),itemsReady:srv.enabled?.items!==false&&loot.ready(srv.id),sessions:[]};
}
// In-game tracking. The game asks every few seconds (K|secret~Q|1~) and gets every requested waypoint for that server:
//   G|<generation>~W|<player id>|<x>|<y>|<z>|<title>~...
// The generation changes when players join or relog, so the mod knows to hand the waypoints out again.
const rosters=new Map(),gamePolls=new Map(),scanRequests=new Map(),arrivals=new Map(),ARRIVED=2500;
const tracksFor=srv=>store.tracks[srv.id]||={};
function rosterChanged(srv,codes){const key=JSON.stringify(Object.entries(codes).sort()),old=rosters.get(srv.id);if(old?.key!==key){rosters.set(srv.id,{key,generation:(old?.generation||Date.now()%1e6)+1});if(Object.keys(codes).some(id=>!old?.key.includes(id))){icons.wake();maps.wake()}}}
const plain=s=>String(s).normalize("NFKD").replace(/[^\x20-\x7E]/g,"").replace(/[|~]/g," ").replace(/\s+/g," ").trim().slice(0,60)||"Tracked location";
function waypoints(srv,here){
  const now=Date.now();let out="",changed=false;
  for(const [id,t] of Object.entries(tracksFor(srv))){if(!here(id))continue;if(!t.sentAt){t.sentAt=now;changed=true}out+=`W|${id}|${Math.round(t.x)}|${Math.round(t.y)}|${Math.round(t.z)}|${plain(t.title)}~`}
  if(changed)save();gamePolls.set(srv.id,now);return out;
}
const needsResources=srv=>srv.enabled?.resources!==false&&resources.missing(srv.id);
const newRequest=full=>`${crypto.randomBytes(5).toString("hex")}|${full?1:0}`;
function trackReply(srv){
  let out=`G|${rosters.get(srv.id)?.generation||0}~`+waypoints(srv,id=>id in (linkCodes.get(srv.id)?.codes||{}));
  // X|<request>|<1 = resources too>. The request is new each time the website starts, which tells the game to find everything again.
  // Wait for the first data, so the map is known: a different map than last time clears the saved lists, and then resources are needed too.
  if(!scanRequests.has(srv.id)&&linkCodes.has(srv.id))scanRequests.set(srv.id,newRequest(needsResources(srv)));
  if(scanRequests.has(srv.id))out+=`X|${scanRequests.get(srv.id)}~`;
  return out+skipScan([srv])+askIcon([srv])+askMap([srv]);
}
// Servers in a cluster ask with the same id, so every one gets the same answer and uses only the waypoints of its own players.
// A player counts as being on the server that reported them last.
const scanSteps=new Map(); // last progress step shown in the window
const SETTLE=180000,SCAN_AGAIN=900000,clusterScans=new Map();
function clusterReply(cluster){
  const now=Date.now(),live=cluster.servers.map(m=>m.server).filter(s=>now-(linkCodes.get(s.id)?.updatedAt||0)<60000);
  const where=new Map();for(const s of live)for(const id of Object.keys(linkCodes.get(s.id).codes)){const o=where.get(id);if(!o||linkCodes.get(s.id).updatedAt>linkCodes.get(o.id).updatedAt)where.set(id,s)}
  let out=`G|${cluster.servers.reduce((n,m)=>n+(rosters.get(m.server.id)?.generation||0),0)%2e9}~`;
  for(const s of live)out+=waypoints(s,id=>where.get(id)===s);
  // One scan request for all. Ask again when a server still has no finished list a while after it first sent data, at most once for each.
  const scan=clusterScans.get(cluster.id)||{first:new Map(),asked:new Set(),at:0};clusterScans.set(cluster.id,scan);
  for(const s of live)if(!scan.first.has(s.id))scan.first.set(s.id,now);
  const late=live.filter(s=>!scan.asked.has(s.id)&&now-scan.first.get(s.id)>SETTLE&&(needsResources(s)&&!resources.scanning(s.id)||s.enabled?.spawns!==false&&!spawns.get(s.id).live&&!spawns.scanning(s.id)));
  if(live.length&&(!scan.request||late.length&&now-scan.at>SCAN_AGAIN)){for(const s of late)scan.asked.add(s.id);scan.request=newRequest(live.some(needsResources));scan.at=now}
  if(scan.request)out+=`X|${scan.request}~`;
  return out+skipScan(cluster.servers.map(m=>m.server))+askIcon(live)+askMap(live);
}
function checkArrivals(srv,players){
  const tracks=tracksFor(srv);let changed=false;
  for(const [id,t] of Object.entries(tracks)){const p=players[id];if(p&&Math.hypot(p.x-t.x,p.y-t.y)<ARRIVED){delete tracks[id];arrivals.set(`${srv.id}:${id}`,{title:t.title,at:Date.now()});changed=true}}
  if(changed)save();
}
function trackState(srv,id){
  const t=tracksFor(srv)[id],a=arrivals.get(`${srv.id}:${id}`),supported=Date.now()-(gamePolls.get(srv.id)||0)<30000;
  return {supported,tracking:t?{markerId:t.markerId,title:t.title,category:t.category,lat:t.lat,lon:t.lon,z:t.z,sent:!!t.sentAt}:null,arrived:a&&Date.now()-a.at<60000?a:null};
}
for(const srv of cfg.servers)if(srv.enabled?.resources!==false)try{resources.preload(srv.id,named(srv))}catch(e){console.warn(`${srv.id}: the included resource list could not be loaded (${e.message}).`)}
function serve(req,res){const url=new URL(req.url,"http://localhost");const files={"/":"index.html","/index.html":"index.html","/app.js":"app.js","/style.css":"style.css","/chevron.svg":"chevron.svg"};const pic=/^\/art\/icons\/([a-z0-9-]+)\.webp$/.exec(url.pathname)?.[1];if(pic&&art.icons.has(pic)){const drawn=art.own.get(pic);res.writeHead(200,{"Content-Type":drawn?"image/png":"image/webp","Cache-Control":"public, max-age=604800","X-Content-Type-Options":"nosniff"});fs.createReadStream(drawn||path.join(root,"art","icons",pic+".webp")).pipe(res);return}const name=files[url.pathname];if(!name){json(res,404,{error:"Not found"});return}const type=name.endsWith(".js")?"text/javascript":name.endsWith(".css")?"text/css":name.endsWith(".svg")?"image/svg+xml":"text/html";res.writeHead(200,{"Content-Type":type+"; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'self'; img-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'"});fs.createReadStream(path.join(root,name)).pipe(res)}
const server=http.createServer(async(req,res)=>{try{
  if(req.method==="HEAD")req.method="GET";
  if(cfg.basePath){if(req.url.split("?")[0]===cfg.basePath){res.writeHead(302,{Location:cfg.basePath+"/"});res.end();return}if(req.url.startsWith(cfg.basePath+"/"))req.url=req.url.slice(cfg.basePath.length)}
  const url=new URL(req.url,"http://localhost"),route=url.pathname;
  if(req.method==="GET"&&route==="/api/health"){json(res,200,{ok:true});return}
  if(req.method==="GET"&&route==="/api/servers"){const id=eos(req);json(res,200,{servers:cfg.servers.map(s=>({id:s.id,name:s.name,mapImage:s.mapImageFile?"own":mapName(s)||maps.get(mapOf(s)||s.map||s.id)?.version||null,...(viewsOf(s)?{views:viewsOf(s)}:{}),linked:!!(id&&linked(id,s))}))});return}
  if(req.method==="GET"&&route==="/api/map-image"){
    const srv=target(url.searchParams.get("server"));const drawn=srv&&!srv.mapImageFile&&mapName(srv),game=srv&&!srv.mapImageFile&&!drawn&&maps.get(mapOf(srv)||srv.map||srv.id);if(!srv||!srv.mapImageFile&&!drawn&&!game){json(res,404,{error:"Map image unavailable"});return}
    const part=drawn&&url.searchParams.get("view")&&viewsOf(srv)?.find(v=>v.id===url.searchParams.get("view"));if(part&&!part.image){json(res,404,{error:"Map image unavailable"});return}
    const file=drawn?path.join(root,"art","maps",(part?part.image:drawn)+".webp"):game?game.file:ownFile(srv.mapImageFile);
    const mime={".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".webp":"image/webp"}[path.extname(file).toLowerCase()];
    if(!mime){json(res,400,{error:"Unsupported map image"});return}
    try{const stat=fs.statSync(file);if(!stat.isFile()||stat.size>25_000_000)throw Error("Map image unavailable")}catch{json(res,404,{error:"Map image unavailable"});return}
    res.writeHead(200,{"Content-Type":mime,"Cache-Control":"public, max-age=3600","X-Content-Type-Options":"nosniff"});fs.createReadStream(file).pipe(res);return
  }
  if(req.method==="GET"&&route==="/api/snapshot"){
    const srv=target(url.searchParams.get("server")),id=eos(req);
    if(!srv){json(res,404,{error:"Unknown server"});return}
    if(!id||!linked(id,srv)){json(res,403,{error:"Link EOS ID to this server first"});return}
    json(res,200,snapshotFor(srv,id),req);return
  }
  if(req.method==="GET"&&route==="/api/spawns"){
    const srv=target(url.searchParams.get("server")),id=eos(req),type=String(url.searchParams.get("type")||"").slice(0,80);
    if(!srv){json(res,404,{error:"Unknown server"});return}
    if(!id||!linked(id,srv)){json(res,403,{error:"Link EOS ID to this server first"});return}
    json(res,200,{type,areas:(srv.enabled?.spawns===false?[]:spawns.areas(srv.id,type,srv.mapBounds,areaOf(srv))).map(withIcon)},req);return
  }
  if(req.method==="GET"&&(route==="/api/items"||route==="/api/item")){
    const srv=target(url.searchParams.get("server")),id=eos(req);
    if(!srv){json(res,404,{error:"Unknown server"});return}
    if(!id||!linked(id,srv)){json(res,403,{error:"Link EOS ID to this server first"});return}
    if(route==="/api/item"){
      const r=itemPlaces(srv,id,String(url.searchParams.get("name")||"").slice(0,120));if(!r){json(res,404,{error:"That item is not in any loot on this server"});return}
      wantIcon(srv,r.classes[0],r.name);json(res,200,{name:r.name,other:r.other,places:r.places.map(({from,...m})=>withIcon(m))},req);return
    }
    const r=srv.enabled?.items===false?{total:0,items:[]}:loot.search(srv.id,String(url.searchParams.get("q")||"").slice(0,80),url.searchParams.get("type"));
    for(const t of r.items.slice(0,30))wantIcon(srv,t.cls,t.name);
    json(res,200,{total:r.total,items:r.items.map(({cls,...t})=>({...t,icon:art.icon({category:"items",name:t.name})}))},req);return
  }
  if(req.method==="GET"&&route==="/api/resources"){
    const srv=target(url.searchParams.get("server")),id=eos(req),type=String(url.searchParams.get("type")||"").slice(0,80);
    if(!srv){json(res,404,{error:"Unknown server"});return}
    if(!id||!linked(id,srv)){json(res,403,{error:"Link EOS ID to this server first"});return}
    const v=srv.enabled?.resources===false?{all:{heat:"",spots:[]}}:resources.views(srv.id,type,srv.mapBounds,whole(srv),areaOf(srv));
    const shown=p=>({heat:p.heat,spots:p.spots.map(withIcon)});json(res,200,v.all?{type,...shown(v.all)}:{type,views:Object.fromEntries(Object.entries(v).map(([k,p])=>[k,shown(p)]))},req);return
  }
  if(req.method==="GET"&&route==="/api/me"){const id=eos(req);json(res,200,{linked:!!id,eosId:id});return}
  if(req.method==="POST"&&route==="/api/notes/progress"){
    const id=eos(req),input=await body(req),srv=target(input.server);
    if(!srv){json(res,404,{error:"Unknown server"});return}
    if(!id||!linked(id,srv)){json(res,403,{error:"Link EOS ID to this server first"});return}
    if(typeof input.markerId!=="string"||input.markerId.length>200||typeof input.obtained!=="boolean"||!snapshotFor(srv,id).markers.some(m=>m.category==="notes"&&m.id===input.markerId)){json(res,400,{error:"Unknown explorer note"});return}
    const player=store.players[id];player.progress||={};player.progress[srv.id]||={notes:{}};player.progress[srv.id].notes||={};
    if(input.obtained)player.progress[srv.id].notes[input.markerId]=true;else delete player.progress[srv.id].notes[input.markerId];
    save();json(res,200,{obtained:input.obtained});return
  }
  if(req.method==="GET"&&route==="/api/position"){
    const srv=target(url.searchParams.get("server")),id=eos(req);
    if(!srv){json(res,404,{error:"Unknown server"});return}
    if(!id||!linked(id,srv)){json(res,403,{error:"Link EOS ID to this server first"});return}
    const feed=positions.get(srv.id),fresh=feed&&Date.now()-feed.updatedAt<feed.refreshSeconds*3000;
    json(res,200,{enabled:!!(fresh&&feed.enabled),position:fresh&&feed.enabled?feed.players[id]||null:null,refreshSeconds:feed?.refreshSeconds||15,scanner:srv.enabled?.resources===false?null:resources.scanner(srv.id),...trackState(srv,id)});return
  }
  if(req.method==="POST"&&route==="/api/track"){
    const id=eos(req),input=await body(req),srv=target(input.server);
    if(!srv){json(res,404,{error:"Unknown server"});return}
    if(!id||!linked(id,srv)){json(res,403,{error:"Link your survivor to this server first"});return}
    const tracks=tracksFor(srv);arrivals.delete(`${srv.id}:${id}`);
    if(input.markerId===null){delete tracks[id];save();json(res,200,trackState(srv,id));return}
    if(typeof input.markerId!=="string"||input.markerId.length>200){json(res,400,{error:"Unknown location"});return}
    const type=String(input.resourceType||"").slice(0,80),b=resources.get(srv.id).bounds;
    const creature=String(input.creature||"").slice(0,80),item=String(input.item||"").slice(0,120),m=item?itemPlaces(srv,id,item)?.places.find(m=>m.id===input.markerId):creature?(srv.enabled?.spawns===false?undefined:spawns.areas(srv.id,creature,srv.mapBounds,areaOf(srv)).find(m=>m.id===input.markerId)):type?(srv.enabled?.resources===false?undefined:Object.values(resources.views(srv.id,type,srv.mapBounds,whole(srv),areaOf(srv))).flatMap(v=>v.spots).find(m=>m.id===input.markerId)):snapshotFor(srv,id).markers.find(m=>m.id===input.markerId);
    if(!m){json(res,404,{error:"That location is no longer on the map"});return}
    const here=positions.get(srv.id)?.players[id],x=Number.isFinite(m.x)?m.x:b&&b.minX+m.lon/100*(b.maxX-b.minX),y=Number.isFinite(m.y)?m.y:b&&b.minY+m.lat/100*(b.maxY-b.minY);
    if(!Number.isFinite(x)||!Number.isFinite(y)){json(res,409,{error:"This map has no scale yet, so the location cannot be tracked"});return}
    tracks[id]={markerId:m.id,title:m.resourceType||m.noteName||m.name||"Tracked location",category:m.category,x,y,z:Number.isFinite(m.z)?m.z:here?.z??0,lat:m.lat,lon:m.lon};
    save();json(res,200,trackState(srv,id));return
  }
  if(req.method==="POST"&&route==="/api/mod"){
    const name=url.searchParams.get("server"),cluster=cfg.clusters.get(name),from=cluster||target(name),text=await rawBody(req);
    if(!secretMatches(/^K\|([^|~]*)~/.exec(text)?.[1]||"",from)){if(from&&!warnedSecrets.has(from.id)){warnedSecrets.add(from.id);console.warn(`${from.id}: the game sent data with the wrong ServerSecret.`)}json(res,401,{error:"Server authentication failed"});return}
    if(/^K\|[^|~]*~Q\|1~?$/.test(text)){res.writeHead(200,{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store"});res.end(cluster?clusterReply(cluster):trackReply(from));return}
    // Pictures come from a player's game, so a message with one is never read as anything else.
    if(/^K\|[^|~]*~I\|#map\|/.test(text)){
      const all=cluster?cluster.servers.map(m=>m.server):[from],by=map=>all.find(s=>store.snapshots[s.id]?.map===map),got=maps.receive(text,map=>!!by(map),map=>bounds.get(by(map).id)||by(map).mapBounds||resources.get(by(map).id).bounds);
      json(res,200,{accepted:!!got});return}
    const drawn=/^K\|[^|~]*~I\|([A-Za-z0-9_]{3,122})\|([0-3])\|([0-9A-Fa-f ]+)~?$/.exec(text);
    if(drawn){
      const got=icons.receive(itemLists(cluster?cluster.servers.map(m=>m.server):[from]),drawn[1],drawn[2],drawn[3]);
      // A finished picture is answered like a normal question, so the game can start on the next one without waiting 10 seconds.
      if(got==="saved"){res.writeHead(200,{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store"});res.end(cluster?clusterReply(cluster):trackReply(from));return}
      json(res,200,{accepted:got});return}
    if(/^K\|[^|~]*~I\|/.test(text)){json(res,200,{accepted:false});return}
    const map=/~V\|\d+\|([^|~]{1,80})/.exec(text)?.[1]||"",srv=cluster?cluster.servers.find(m=>m.keys.includes(mapKey(map)))?.server:from;
    if(!srv){if(!warnedMaps.has(`${from.id}:${map}`)&&warnedMaps.size<200){warnedMaps.add(`${from.id}:${map}`);console.warn(`${from.id}: no server in this cluster has the map "${map}". Add one to server-config.json with "cluster": "${from.id}" and "map": "${map}".`)}json(res,404,{error:"No server is set up for this map"});return}
    if(srv.devkit)srv.knownCells=Object.values(resources.source(srv.id)?.cells||{}).flatMap(c=>Object.keys(c));
    srv.area=areaOf(srv);const feed=modFeed.parse(text,srv);
    // Pieces of a resource scan come on their own (RS|1), without players or places, so they must not replace the normal data.
    if(/^K\|[^|~]*~V\|\d+\|[^|~]*~RS\|1~/.test(text)){if(srv.enabled?.resources!==false){resources.ingest(srv.id,feed);const p=resources.percent(srv.id),step=p===null?null:Math.floor(p/5);if(step!==null&&scanSteps.get(srv.id)!==step){scanSteps.set(srv.id,step);console.log(`${srv.id}: resource scan, ${p}% of the map visited (${resources.types(srv.id).length} resources so far).`)}}json(res,200,{accepted:true});return}
    if(!feed.bounds&&!warnedMaps.has(srv.id)){warnedMaps.add(srv.id);console.warn(`${srv.id}: map "${feed.map}" has no mapBounds, so its locations are hidden. Add mapBounds to this server in server-config.json.`)}
    if(!linkCodes.has(srv.id))console.log(`${srv.id}: receiving data from the game (map "${feed.map}", ${feed.markers.length} locations, ${Object.keys(feed.codes).length} players).`);
    if(feed.rejected.length&&!warnedPlayers.has(srv.id)){warnedPlayers.add(srv.id);console.warn(`${srv.id}: ignored a player without an EOS ID (${feed.rejected[0]}). For DevKit testing add "devkit": true to this server in server-config.json.`)}
    if(srv.devkit)fs.writeFileSync(path.join(dataDir,`debug-${srv.id}.json`),JSON.stringify({map:feed.map,...feed.raw},null,1));
    const on=c=>srv.enabled?.[c]!==false;
    const had=seen(store.snapshots[srv.id],feed.map,feed.markers),enabled=Object.fromEntries(categories.map(c=>[c,listed(srv,c,feed.map,feed.markers,had)]));
    const remembered=store.snapshots[srv.id]?.map; // saved right away, so the page knows the map after a restart too
    store.snapshots[srv.id]={version:2,source:"mod",map:feed.map,generatedAt:new Date().toISOString(),refreshSeconds:30,enabled,...(had.length?{seen:had}:{}),markers:feed.markers.filter(m=>enabled[m.category]),playerMarkers:{}};
    positions.set(srv.id,{updatedAt:Date.now(),enabled:on("playerLocation"),refreshSeconds:20,players:feed.players});
    linkCodes.set(srv.id,{updatedAt:Date.now(),codes:feed.codes});
    rosterChanged(srv,feed.codes);checkArrivals(srv,feed.players);
    let changed=remembered!==feed.map;const known=store.unlocks[srv.id]||={};
    for(const [id,list] of Object.entries(feed.unlocks))if(String(known[id]||"")!==String(list)){known[id]=list;changed=true}
    const towers=store.towers[srv.id]||={};
    for(const [id,list] of Object.entries(feed.towerUnlocks))if(String(towers[id]||"")!==String(list)){towers[id]=list;changed=true}
    if(changed||Date.now()-placesSaved>60000){placesSaved=Date.now();save()} // the places too, so they show right after a restart
    if(on("resources"))resources.ingest(srv.id,feed);
    if(on("spawns"))spawns.ingest(srv.id,feed);
    if(on("items")){loot.ingest(srv.id,feed.map,feed.loot,/~S\|/.test(text));if(feed.bounds)bounds.set(srv.id,feed.bounds)}
    json(res,200,{accepted:true,markers:feed.markers.length,players:Object.keys(feed.players).length});return
  }
  // Forgets this browser only. The survivor's notes and other devices stay as they are, and a new code links again.
  if(req.method==="POST"&&route==="/api/link/unlink"){
    await body(req);const session=cookie(req),id=sessions.get(session);
    if(id){
      sessions.delete(session);delete store.sessions[session];
      if(![...sessions.values()].includes(id))for(const tracks of Object.values(store.tracks))delete tracks[id]; // nobody is left to press Stop
      save();
    }
    res.setHeader("Set-Cookie",`dd_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${cfg.secureCookies?"; Secure":""}`);json(res,200,{linked:false});return
  }
  if(req.method==="POST"&&route==="/api/link/claim"){
    const input=await body(req),srv=target(input.server),who=`ip:${visitor(req)}`,room=`server:${srv?.cluster||srv?.id}`;
    if(!srv){json(res,404,{error:"Unknown server"});return}
    if(claimBlocked(who,cfg.trustProxy?15:5)||claimBlocked(room,30)){json(res,429,{error:"Too many wrong codes. Try again in ten minutes."});return}
    const fresh=group(srv).filter(s=>Date.now()-(linkCodes.get(s.id)?.updatedAt||0)<120000);
    if(!fresh.length){json(res,409,{error:"The website is not receiving data from this server yet. Wait about 30 seconds and try again."});return}
    // While moving between servers of a cluster a player can be on two lists for a moment. The newest one counts.
    const found=new Map();if(/^\d{6}$/.test(input.code))for(const s of fresh.sort((a,b)=>linkCodes.get(a.id).updatedAt-linkCodes.get(b.id).updatedAt))for(const [id,code] of Object.entries(linkCodes.get(s.id).codes))if(code===input.code)found.set(id,s);
    const matches=[...found.keys()];
    if(matches.length!==1){claimFailed(who);claimFailed(room);json(res,400,{error:"Code not found. Stay in game, open the companion panel and check the code."});return}
    const session=crypto.randomBytes(32).toString("hex");const on=found.get(matches[0]);linkSession(session,matches[0],on);
    res.setHeader("Set-Cookie",sessionCookie(session));json(res,200,{linked:true,server:on.id});return
  }
  if(req.method==="GET"){serve(req,res);return}json(res,405,{error:"Method not allowed"});
}catch(err){json(res,400,{error:err.message})}});
if(cfg.publicUrl){
  const site=cfg.publicUrl;
  const write=(s,label)=>{const file=path.join(dataDir,`GameUserSettings-${s.id}.txt`);writePrivate(file,`[CompanionTracker]\r\nWebsiteURL="${site}"\r\nWebsiteQR=${qr.bits(site)}\r\nServerID=${s.id}\r\nServerSecret=${s.collectorSecret}\r\n`);console.log(`Settings for ${label}: ${path.basename(file)}`)};
  for(const c of cfg.clusters.values())write(c,`all ${c.servers.length} servers in the cluster ${c.id}`);
  for(const s of cfg.servers)if(!s.cluster)write(s,s.name);
}
const ready=()=>console.log(`ASA Companion Tracker listening on ${cfg.host||"all addresses"}, port ${cfg.port}${cfg.publicUrl?` - ${cfg.publicUrl}`:""}`);
if(cfg.host)server.listen(cfg.port,cfg.host,ready);else server.listen(cfg.port,ready);
server.on("error",err=>{console.error(err.code==="EADDRINUSE"?`Port ${cfg.port} is already in use. Close the other copy first.`:err.message);process.exit(1)});
process.on("SIGTERM",()=>process.exit(0));
