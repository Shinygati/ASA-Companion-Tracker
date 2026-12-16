"use strict";
// Picks the in-game icon for each marker and the map picture for each map. Files live in art/icons and art/maps.
const fs=require("node:fs"),path=require("node:path");
const list=dir=>{try{return fs.readdirSync(path.join(__dirname,"art",dir)).filter(f=>/^[A-Za-z0-9-]+\.webp$/.test(f)).map(f=>f.slice(0,-5))}catch{return []}};
const icons=new Set(list("icons")),maps=new Map(list("maps").map(m=>[m.toLowerCase(),m]));
const slug=s=>String(s).toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const own=new Map(); // pictures that came from the game, see icons.js
const known=name=>{const s=slug(name);return icons.has(s)||!!SAME[s]};
const add=(name,file)=>{const s=slug(name);if(s&&!icons.has(s)){icons.add(s);own.set(s,file)}};
function addFolder(dir){try{for(const f of fs.readdirSync(dir))if(/^[a-z0-9-]+\.png$/.test(f))add(f.slice(0,-4),path.join(dir,f))}catch{}}
const has=(name,fallback)=>icons.has(name)?name:fallback;
const RESOURCE=[[/wood/i,"wood"],[/mushroom/i,"rare-mushroom"],[/flower|plant/i,"rare-flower"],[/berry/i,"mejoberry"],[/pearl/i,"silica-pearls"],[/crystal|gem/i,"crystal"],[/gas/i,"congealed-gas-ball"],[/oil/i,"oil"],[/salt/i,"raw-salt"],[/fiber|grass/i,"fiber"],[/sap/i,"sap"],[/metal|ore/i,"metal"]];
const SAME={honey:"giant-bee-honey",salt:"raw-salt","silica-pearl":"silica-pearls","angler-gel":"anglergel",carrot:"rockarrot",lemon:"citronal",corn:"longrass",potato:"savoroot","crystallized-sap":"red-crystalized-sap"};
const NOTE=[[/helena/i,"notehelena"],[/rockwell/i,"noterockwell"],[/meiyin|mei yin/i,"notemeiyin"],[/nerva/i,"notenerva"],[/dahkeya/i,"notedahkeya"],[/raia/i,"noteraia"],[/one who waits/i,"noteshewhowaits"],[/grad journal/i,"notegradstudent"],[/diana/i,"notediana"],[/santiago/i,"notesantiago"],[/nida/i,"notenida"],[/gabriel/i,"notegabriel"],[/dear jane/i,"notedearjane"],[/bob/i,"notebob"],[/hln-a/i,"notehln-a"]];
const BOSS=[[/broodmother/i,"broodmother-portal"],[/megapithecus/i,"megapithecus-trophy"],[/dragon|manticore/i,"dragon-trophy"],[/./,"rockwell-trophy"]];
const first=(rules,text,fallback)=>rules.find(([r])=>r.test(text))?.[1]||fallback;
function icon(m){
  switch(m.category){
    case "resources":{const s=slug(m.resourceType);return has(s,SAME[s]||first(RESOURCE,m.resourceType,"fiber"))}
    case "artifacts":return has(slug(m.name),"artifact-of-the-hunter");
    case "dams":return "giant-beaver-dam";
    case "drops":return "orbital-supply-drop";
    case "loot":return has(m.look||"","white-beacon");
    case "notes":return m.scope==="boss"?first(BOSS,m.noteName||""):first(NOTE,m.noteName||m.name||"","note");
    case "glitches":return "notehln-a";
    case "spawns":return "footprint";
    case "lootspots":return has(m.look||"","white-crate");
    case "items":return has(slug(m.name),SAME[slug(m.name)]||"fiber");
    case "nests":return "dragon-nest";
    case "outposts":return has(m.look||"","outpost");
    case "missions":return "mission-area";
    case "terminals":return has(m.look||"","city-terminal");
    case "watchtowers":return "obelisk";
    case "veins":return "element-node";
  }
  return "map-icon";
}
// "TheIsland_WP", "TheIsland" and "the-island" all find art/maps/TheIsland.webp.
function map(name){return maps.get(String(name||"").toLowerCase().replace(/_wp$/,"").replace(/[^a-z0-9]/g,""))||null}
module.exports={icon,map,icons,own,known,add,addFolder,slug,folderCount:()=>own.size};
