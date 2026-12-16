"use strict";
// Loads settings the same way on Windows, Linux, Docker and managed Node.js hosts.
// Hosts usually pass PORT. Everything else comes from server-config.json, or from COMPANION_CONFIG (the same JSON as text).
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const newSecret=()=>crypto.randomBytes(32).toString("hex");
const needsSecret=s=>!s.collectorSecret||String(s.collectorSecret).includes("REPLACE");
function writePrivate(file,text){fs.writeFileSync(file,text,{mode:0o600})}
// "TheIsland_WP", "The Island" and "the-island" are the same map.
const mapKey=s=>String(s||"").toLowerCase().replace(/_wp$/,"").replace(/[^a-z0-9]/g,"");
function load(root,env=process.env,log=console.log){
  const dataDir=env.COMPANION_DATA?path.resolve(env.COMPANION_DATA):root,file=path.join(dataDir,"server-config.json");
  fs.mkdirSync(dataDir,{recursive:true});
  let cfg,changed=false;
  if(env.COMPANION_CONFIG)cfg=JSON.parse(env.COMPANION_CONFIG);
  else if(fs.existsSync(file))cfg=JSON.parse(fs.readFileSync(file,"utf8").replace(/^﻿/,""));
  else{cfg={publicUrl:env.PUBLIC_URL||"http://127.0.0.1:8787",servers:[{id:"my-server",name:"My server"}]};changed=true;log(`First run: created ${file}. Set publicUrl and your servers there, then restart.`)}
  if(!Array.isArray(cfg.servers)||!cfg.servers.length)throw Error("Configure at least one server");
  for(const s of cfg.servers)if(needsSecret(s)){
    if(env.COMPANION_CONFIG)throw Error(`COMPANION_CONFIG: server "${s.id}" needs a collectorSecret (32 or more random characters)`);
    s.collectorSecret=newSecret();changed=true;log(`Created a new secret for ${s.id}.`);
  }
  const ids=new Set();
  for(const s of cfg.servers){
    if(!/^[a-z0-9_-]+$/.test(s.id)||typeof s.name!=="string")throw Error("Each server needs a name and an id made of a-z, 0-9, - or _");
    if(ids.has(s.id))throw Error(`Two servers share the id "${s.id}"`);ids.add(s.id);
    if(!/^[A-Za-z0-9_-]{32,200}$/.test(s.collectorSecret))throw Error(`The collectorSecret for "${s.id}" must be 32 or more letters and numbers. Delete it and restart to get a new one.`);
  }
  // Servers with the same "cluster" share one ServerID and secret, for game servers that all read the same GameUserSettings.ini.
  // The map name in the data then tells them apart: it must match the server's "map", or its id or name when that is not set.
  const clusters=new Map();
  for(const s of cfg.servers){
    if(s.cluster===undefined||s.cluster==="")continue;
    if(!/^[a-z0-9_-]+$/.test(s.cluster))throw Error(`The cluster of "${s.id}" must be made of a-z, 0-9, - or _`);
    if(ids.has(s.cluster))throw Error(`"${s.cluster}" is both a cluster and a server id. Rename one of them.`);
    if(!clusters.has(s.cluster)){
      const saved=(cfg.clusterSecrets||={});
      if(!Object.hasOwn(saved,s.cluster)||needsSecret({collectorSecret:saved[s.cluster]})){
        if(env.COMPANION_CONFIG)throw Error(`COMPANION_CONFIG: clusterSecrets needs "${s.cluster}" (32 or more random characters)`);
        Object.defineProperty(saved,s.cluster,{value:newSecret(),enumerable:true,configurable:true,writable:true});changed=true;log(`Created a new secret for the cluster ${s.cluster}.`);
      }
      if(!/^[A-Za-z0-9_-]{32,200}$/.test(saved[s.cluster]))throw Error(`The secret for the cluster "${s.cluster}" must be 32 or more letters and numbers. Delete it and restart to get a new one.`);
      clusters.set(s.cluster,{id:s.cluster,collectorSecret:saved[s.cluster],servers:[]});
    }
    const keys=s.map?[mapKey(s.map)]:[...new Set([mapKey(s.id),mapKey(s.name)])],other=clusters.get(s.cluster).servers.find(o=>o.keys.some(k=>keys.includes(k)));
    if(other)throw Error(`"${other.server.id}" and "${s.id}" are the same map in the cluster "${s.cluster}". Servers that share settings need different maps.`);
    clusters.get(s.cluster).servers.push({server:s,keys});
  }
  if(changed&&!env.COMPANION_CONFIG)writePrivate(file,JSON.stringify(cfg,null,2));
  const publicUrl=String(env.PUBLIC_URL||cfg.publicUrl||"").replace(/\/+$/,"");
  if(publicUrl&&!/^https?:\/\/[^\s|~"]+$/.test(publicUrl))throw Error("publicUrl must be a plain http(s) address");
  const hosted=!!env.PORT;
  return {...cfg,clusters,dataDir,publicUrl,
    basePath:publicUrl?new URL(publicUrl).pathname.replace(/\/+$/,""):"",
    port:env.PORT?(/^\d+$/.test(env.PORT)?Number(env.PORT):env.PORT):Number(cfg.port)||8787,
    host:env.COMPANION_HOST||(hosted?undefined:cfg.host||"127.0.0.1"),
    secureCookies:cfg.secureCookies===true||publicUrl.startsWith("https://"),
    // How many reverse proxies sit in front. Hosts that set PORT always have one.
    trustProxy:cfg.trustProxy===undefined?(hosted?1:0):Number(cfg.trustProxy)||0};
}
module.exports={load,mapKey,writePrivate,newSecret};
