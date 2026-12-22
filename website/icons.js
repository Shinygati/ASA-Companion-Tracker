"use strict";
// Pictures for resources and items that have none in art/icons, such as modded ones. The website names one item class at a time in its answer
// to the game ("I|<item class>~"). The game of one online player draws that item's own icon and the mod sends it back in four strips:
//   K|<secret>~I|<item class>|<strip 0-3>|<64 x 16 pixels, RRGGBBAA each>~
// The finished picture gets the same edge as the other icons and is kept in icons/, next to server-config.json.
const fs=require("node:fs"),path=require("node:path"),zlib=require("node:zlib");
const SIZE=64,STRIP=SIZE*16*8,OUT=96,ART=80,PAD=(OUT-ART)/2;
const CREAM=[243,239,226],DARK=[22,22,22],MAX=3000,BUSY=8000;
function crc(buf){let c=~0;for(const b of buf){c^=b;for(let k=0;k<8;k++)c=c&1?c>>>1^0xedb88320:c>>>1}return ~c>>>0}
function png(size,rgba){
  const chunk=(type,data)=>{const head=Buffer.from(type),n=Buffer.alloc(4),e=Buffer.alloc(4),body=Buffer.concat([head,data]);n.writeUInt32BE(data.length);e.writeUInt32BE(crc(body));return Buffer.concat([n,body,e])};
  const h=Buffer.alloc(13);h.writeUInt32BE(size,0);h.writeUInt32BE(size,4);h.set([8,6,0,0,0],8);
  const raw=Buffer.alloc(size*(size*4+1));for(let y=0;y<size;y++)rgba.copy(raw,y*(size*4+1)+1,y*size*4,(y+1)*size*4);
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",h),chunk("IDAT",zlib.deflateSync(raw)),chunk("IEND",Buffer.alloc(0))]);
}
// Enlarges the 64 x 64 picture a little and draws the cream and dark edge around its shape. Returns null for an empty picture.
function finish(src){
  const at=(x,y,c)=>src[(Math.min(SIZE-1,Math.max(0,y))*SIZE+Math.min(SIZE-1,Math.max(0,x)))*4+c],art=new Float32Array(OUT*OUT*4);let filled=0;
  for(let y=0;y<ART;y++)for(let x=0;x<ART;x++){
    const u=(x+.5)*SIZE/ART-.5,v=(y+.5)*SIZE/ART-.5,x0=Math.floor(u),y0=Math.floor(v),o=((y+PAD)*OUT+x+PAD)*4;
    for(const [dx,dy] of [[0,0],[1,0],[0,1],[1,1]]){const w=(dx?u-x0:1-u+x0)*(dy?v-y0:1-v+y0),a=at(x0+dx,y0+dy,3)/255*w;for(let c=0;c<3;c++)art[o+c]+=at(x0+dx,y0+dy,c)*a;art[o+3]+=a}
    if(art[o+3]>.5)filled++;
  }
  if(filled<40)return null;
  const out=Buffer.alloc(OUT*OUT*4);
  for(let y=0;y<OUT;y++)for(let x=0;x<OUT;x++){
    let near=99;for(let dy=-8;dy<=8;dy++)for(let dx=-8;dx<=8;dx++){const X=x+dx,Y=y+dy;if(X>=0&&Y>=0&&X<OUT&&Y<OUT&&art[(Y*OUT+X)*4+3]>.5)near=Math.min(near,Math.hypot(dx,dy))}
    const o=(y*OUT+x)*4,a=art[o+3],dark=Math.min(1,Math.max(0,7-near)),cream=Math.min(1,Math.max(0,4.5-near)),alpha=a+(1-a)*dark;if(!alpha)continue;
    for(let c=0;c<3;c++)out[o+c]=Math.round((art[o+c]+(1-a)*dark*(CREAM[c]*cream+DARK[c]*(1-cream)))/alpha);
    out[o+3]=Math.round(alpha*255);
  }
  return out;
}
class Icons{
  constructor(root,art,nameOf){this.dir=path.join(root,"icons");this.art=art;this.nameOf=nameOf;this.parts=new Map();this.tries=new Map();this.busy=0;art.addFolder(this.dir)}
  // Item classes in these lists whose name has no picture. A Map holds class -> name, for items someone looks at in the item finder.
  missing(lists){const out=new Map();for(const items of lists)if(items instanceof Map){for(const [cls,name] of items)if(this.art.known(name))items.delete(cls);else out.set(cls,name)}else for(const cls of Object.values(items||{}).flat()){const name=/^[A-Za-z0-9_]{3,120}_C$/.test(cls)&&this.nameOf(cls);if(name&&!this.art.known(name))out.set(cls,name)}return out}
  // Asks for one at a time, and less and less often when nothing comes back (nobody is online, or the item has no icon).
  // One picture at a time: a game that is still drawing must not get a second request.
  next(lists,now=Date.now()){
    if(now<this.busy)return "";
    const pick=[...this.missing(lists).keys()].map(cls=>[cls,this.tries.get(cls)||{n:0,at:0}]).filter(([,t])=>now>=t.at).sort((a,b)=>a[1].n-b[1].n)[0];if(!pick)return "";
    const [cls,t]=pick;this.tries.set(cls,{n:t.n+1,at:now+Math.min(600000,20000*2**Math.min(t.n,9))});this.busy=now+BUSY;return cls;
  }
  // Someone joined: try again right away, starting with the ones that were asked for least.
  wake(){for(const t of this.tries.values())t.at=0}
  receive(lists,cls,strip,hex){
    hex=hex.replace(/ /g,""); // the game puts a space between pixels
    const name=this.missing(lists).get(cls);if(!name||!/^[0-3]$/.test(strip)||hex.length!==STRIP||!/^[0-9A-Fa-f]+$/.test(hex))return false;
    const p=this.parts.get(cls)||[];this.parts.set(cls,p);p[strip]=Buffer.from(hex,"hex");
    if(this.parts.size>8)this.parts.delete(this.parts.keys().next().value);
    if([0,1,2,3].some(i=>!p[i]))return true;
    this.parts.delete(cls);this.busy=0;
    const done=finish(Buffer.concat(p));if(!done){console.warn(`The game sent an empty icon for ${name}.`);return false}
    if(this.art.folderCount()>=MAX)return false;
    fs.mkdirSync(this.dir,{recursive:true});const file=path.join(this.dir,this.art.slug(name)+".png");
    fs.writeFileSync(file+".tmp",png(OUT,done));fs.renameSync(file+".tmp",file);this.art.add(name,file);this.tries.delete(cls);console.log(`Saved an icon for ${name}.`);return "saved";
  }
}
module.exports={Icons,finish,png,crc};
