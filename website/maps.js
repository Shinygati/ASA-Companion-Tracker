"use strict";
// Map pictures for maps that have none in art/maps, such as mod maps. The game keeps a minimap picture with its edges for every map that
// has one. The website asks for it in its answer to the game ("M|<map>|<first row>|<last row>~"), and the game of one online player sends
// it row by row, slowly, so nobody notices:
//   K|<secret>~I|#map|<map>|<minX>,<minY>,<maxX>,<maxY>|<row>|<1024 pixels, RRGGBB each>~
// Rows that got lost, or that a player who left did not send, are asked for again. The finished picture is kept in maps/, next to
// server-config.json, with the area it shows. That is the map's GPS square (0 to 100), or more when the map goes on outside of it.
// Delete it there to get a new one.
const fs=require("node:fs"),path=require("node:path"),zlib=require("node:zlib");
const SIZE=1024,QUIET=15000,FIRST=30000,LONGEST=3600000,EMPTY=[20,28,34];
const ROW=/^K\|[^|~]*~I\|#map\|([A-Za-z0-9_]{1,80})\|(-?\d{1,9}),(-?\d{1,9}),(-?\d{1,9}),(-?\d{1,9})\|(\d{1,4})\|([0-9A-Fa-f]+)~?$/;
const key=map=>String(map||"").toLowerCase().replace(/_wp$/,"").replace(/[^a-z0-9_]/g,"");
// A small RGB picture file. Each row is stored as the difference to the row above, which makes it a lot smaller.
function png(rgb,crc){
  const chunk=(type,data)=>{const body=Buffer.concat([Buffer.from(type),data]),n=Buffer.alloc(4),e=Buffer.alloc(4);n.writeUInt32BE(data.length);e.writeUInt32BE(crc(body));return Buffer.concat([n,body,e])};
  const h=Buffer.alloc(13),W=SIZE*3,raw=Buffer.alloc(SIZE*(W+1));h.writeUInt32BE(SIZE,0);h.writeUInt32BE(SIZE,4);h.set([8,2,0,0,0],8);
  for(let y=0;y<SIZE;y++){const o=y*(W+1);raw[o]=y?2:0;for(let i=0;i<W;i++)raw[o+1+i]=y?rgb[y*W+i]-rgb[(y-1)*W+i]&255:rgb[i]}
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",h),chunk("IDAT",zlib.deflateSync(raw,{level:9})),chunk("IEND",Buffer.alloc(0))]);
}
// Cuts or widens the picture so that it covers exactly the square of the map's GPS.
function fit(rgb,has,want){
  const w=has.maxX-has.minX,h=has.maxY-has.minY,near=(a,b,s)=>Math.abs(a-b)<s/SIZE;
  if(near(has.minX,want.minX,w)&&near(has.maxX,want.maxX,w)&&near(has.minY,want.minY,h)&&near(has.maxY,want.maxY,h))return rgb;
  const out=Buffer.alloc(rgb.length),at=(x,y,c)=>rgb[(Math.min(SIZE-1,Math.max(0,y))*SIZE+Math.min(SIZE-1,Math.max(0,x)))*3+c];let inside=0;
  for(let y=0;y<SIZE;y++)for(let x=0;x<SIZE;x++){
    const u=(want.minX+(x+.5)/SIZE*(want.maxX-want.minX)-has.minX)/w*SIZE-.5,v=(want.minY+(y+.5)/SIZE*(want.maxY-want.minY)-has.minY)/h*SIZE-.5,o=(y*SIZE+x)*3;
    if(u<-.5||v<-.5||u>SIZE-.5||v>SIZE-.5){out.set(EMPTY,o);continue}
    const x0=Math.floor(u),y0=Math.floor(v),fx=u-x0,fy=v-y0;inside++;
    for(let c=0;c<3;c++)out[o+c]=Math.round((at(x0,y0,c)*(1-fx)+at(x0+1,y0,c)*fx)*(1-fy)+(at(x0,y0+1,c)*(1-fx)+at(x0+1,y0+1,c)*fx)*fy);
  }
  return inside>=SIZE*SIZE*.05?out:null;
}
// The square to show: the GPS square and everything the game's picture covers.
function whole(gps,has){
  if(!gps)return has;const w=gps.maxX-gps.minX,h=gps.maxY-gps.minY;
  if(has.maxX-has.minX>3*w||has.maxY-has.minY>3*h||has.minX>gps.maxX||has.maxX<gps.minX||has.minY>gps.maxY||has.maxY<gps.minY)return gps; // edges that make no sense
  const a={minX:Math.min(gps.minX,has.minX),maxX:Math.max(gps.maxX,has.maxX),minY:Math.min(gps.minY,has.minY),maxY:Math.max(gps.maxY,has.maxY)};
  const more=Math.max((a.maxX-a.minX)/w,(a.maxY-a.minY)/h);if(more<1.02)return gps;
  const padX=(more*w-(a.maxX-a.minX))/2,padY=(more*h-(a.maxY-a.minY))/2;return {minX:a.minX-padX,maxX:a.maxX+padX,minY:a.minY-padY,maxY:a.maxY+padY};
}
class Maps{
  constructor(root,crc){this.dir=path.join(root,"maps");this.crc=crc;this.work=new Map();this.done=new Map();try{for(const f of fs.readdirSync(this.dir))if(/^[a-z0-9_]+\.png$/.test(f))this.note(f.slice(0,-4))}catch{}}
  note(k){const file=path.join(this.dir,k+".png");let area=null;try{area=JSON.parse(fs.readFileSync(path.join(this.dir,k+".json"),"utf8")).area}catch{}
    this.done.set(k,{file,area,version:`${k}-${Math.round(fs.statSync(file).mtimeMs)}`})}
  get(map){return this.done.get(key(map))||null}
  // Pictures without a saved area were cut to the GPS square by an earlier version, so they are shown until a new one is there.
  has(k){return !!this.done.get(k)?.area}
  // What to ask the game for: the first rows that are missing. Nothing while rows are coming in, and less and less often without an answer.
  ask(map,now=Date.now()){
    const k=key(map);if(!k||!/^[A-Za-z0-9_]{1,80}$/.test(map)||this.has(k))return "";
    const w=this.work.get(k)||{rows:[],have:0,tries:0,next:0,edges:""};this.work.set(k,w);if(now<w.next)return "";
    let first=0;while(w.rows[first])first++;let last=first;while(last<SIZE-1&&!w.rows[last+1])last++;
    w.next=now+Math.min(LONGEST,FIRST*2**Math.min(w.tries,8));w.tries++;return `M|${map}|${first}|${last}~`;
  }
  // Someone joined: they may be able to send it.
  wake(){for(const w of this.work.values())if(!w.blank){w.next=Math.min(w.next,Date.now()+FIRST);w.tries=0}}
  receive(text,allowed,boundsOf,now=Date.now()){
    const m=ROW.exec(text);if(!m)return false;
    const [,map,x0,y0,x1,y1,n,hex]=m,k=key(map),w=this.work.get(k),row=Number(n),edges=[x0,y0,x1,y1].join();
    if(!w||this.has(k)||!allowed(map)||row>=SIZE||hex.length!==SIZE*6||Number(x1)<=Number(x0)||Number(y1)<=Number(y0))return false;
    if(w.edges!==edges){w.edges=edges;w.rows=[];w.have=0}
    w.tries=0;w.next=now+QUIET;if(!w.rows[row])w.have++;w.rows[row]=Buffer.from(hex,"hex");
    if(w.have===1)console.log(`Getting a map picture for ${map} from the game.`);
    if(w.have<SIZE)return true;
    const rgb=Buffer.concat(w.rows),first=rgb.subarray(0,3);w.rows=[];w.have=0;
    let same=true;for(let i=3;i<rgb.length&&same;i++)same=rgb[i]===first[i%3];
    const has={minX:Number(x0),minY:Number(y0),maxX:Number(x1),maxY:Number(y1)},area=whole(boundsOf(map),has),out=same?null:fit(rgb,has,area);
    if(!out){w.blank=true;w.next=now+6*LONGEST;console.warn(`The game's picture for ${map} is ${same?"empty":"of another area"}, so it is not used. A picture of your own can be set with "mapImageFile".`);return false}
    fs.mkdirSync(this.dir,{recursive:true});const file=path.join(this.dir,k+".png");fs.writeFileSync(path.join(this.dir,k+".json"),JSON.stringify({area}));fs.writeFileSync(file+".tmp",png(out,this.crc));fs.renameSync(file+".tmp",file);
    this.note(k);this.work.delete(k);console.log(`Saved a map picture for ${map}.`);return "saved";
  }
}
module.exports={Maps,fit,whole,SIZE};
