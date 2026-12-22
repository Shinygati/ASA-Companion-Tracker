"use strict";
// Turns a finished resource scan into a file that comes with the website: node make-scan.js resources-dragontopia.json
// It keeps every square and its counts, but exact node positions only for the best spots, which are the only ones the page shows.
const fs=require("node:fs"),path=require("node:path"),zlib=require("node:zlib"),{Resources,itemName}=require("./resources.js"),{parts}=require("./layers.js");
const d=JSON.parse(fs.readFileSync(process.argv[2],"utf8"));
if(!d.live||!d.map||!d.bounds||parts(d.map)&&!d.layered){console.error("This scan is not finished.");process.exit(1)}
const r=new Resources(".");r.data.set("x",d);const spots={};
for(const {name} of r.types("x"))for(const v of Object.values(r.views("x",name)))for(const s of v.spots){
  const key=s.id.slice(`resources-${name}-`.length);
  for(const [cls,items] of Object.entries(d.live.items))if(items.some(i=>itemName(i)===name)&&d.live.spots[cls]?.[key])(spots[cls]||={})[key]=d.live.spots[cls][key];
}
const file=path.join(__dirname,"scans",d.map.replace(/_WP$/,"")+".json.gz");fs.mkdirSync(path.dirname(file),{recursive:true});
fs.writeFileSync(file,zlib.gzipSync(JSON.stringify({bounds:d.bounds,items:d.live.items,cells:d.live.cells,spots}),{level:9}));
console.log(`${path.basename(file)}: ${r.types("x").length} resources, ${Math.round(fs.statSync(file).size/1024)} KB`);
