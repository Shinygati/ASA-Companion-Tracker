"use strict";
// Minimal QR encoder: byte mode, error correction level M, versions 1-6 (URLs up to 106 bytes).
const SPEC=[null,[16,10,1],[28,16,1],[44,26,1],[32,18,2],[43,24,2],[27,16,4]]; // data codewords per block, ec per block, blocks
const EXP=new Uint8Array(512),LOG=new Uint8Array(256);
for(let i=0,x=1;i<255;i++){EXP[i]=x;LOG[x]=i;x<<=1;if(x&256)x^=285}
for(let i=255;i<512;i++)EXP[i]=EXP[i-255];
const mul=(a,b)=>a&&b?EXP[LOG[a]+LOG[b]]:0;
function ecc(data,n){
  let gen=[1];for(let i=0;i<n;i++){const next=new Array(gen.length+1).fill(0);gen.forEach((g,j)=>{next[j]^=g;next[j+1]^=mul(g,EXP[i])});gen=next}
  const rem=[...data,...new Array(n).fill(0)];
  for(let i=0;i<data.length;i++){const f=rem[i];if(f)gen.forEach((g,j)=>{rem[i+j]^=mul(g,f)})}
  return rem.slice(data.length);
}
const MASKS=[(r,c)=>(r+c)%2===0,r=>r%2===0,(r,c)=>c%3===0,(r,c)=>(r+c)%3===0,(r,c)=>(Math.floor(r/2)+Math.floor(c/3))%2===0,(r,c)=>r*c%2+r*c%3===0,(r,c)=>(r*c%2+r*c%3)%2===0,(r,c)=>((r+c)%2+r*c%3)%2===0];
function penalty(m){
  const n=m.length;let score=0,dark=0;const cols=m.map((_,c)=>m.map(row=>row[c]));
  for(const line of [...m,...cols]){
    let run=1;for(let i=1;i<=n;i++){if(i<n&&line[i]===line[i-1])run++;else{if(run>=5)score+=run-2;run=1}}
    const s=line.join("");for(const p of ["10111010000","00001011101"])for(let i=s.indexOf(p);i>=0;i=s.indexOf(p,i+1))score+=40;
  }
  for(let r=0;r<n;r++)for(let c=0;c<n;c++){dark+=m[r][c];if(r<n-1&&c<n-1&&m[r][c]===m[r][c+1]&&m[r][c]===m[r+1][c]&&m[r][c]===m[r+1][c+1])score+=3}
  return score+Math.floor(Math.abs(dark*20-n*n*10)/(n*n))*10;
}
function encode(text){
  const bytes=[...Buffer.from(text,"utf8")];
  const version=SPEC.findIndex(s=>s&&s[0]*s[2]>=bytes.length+2);
  if(version<0)throw Error("Website address is too long for the QR code (106 bytes maximum)");
  const [per,ec,blocks]=SPEC[version],n=17+version*4;
  let bits="0100"+bytes.length.toString(2).padStart(8,"0")+bytes.map(b=>b.toString(2).padStart(8,"0")).join("");
  bits+="0".repeat(Math.min(4,per*blocks*8-bits.length));bits=bits.padEnd(Math.ceil(bits.length/8)*8,"0");
  const data=bits.match(/.{8}/g).map(b=>parseInt(b,2));for(let i=0;data.length<per*blocks;i++)data.push(i%2?17:236);
  const parts=Array.from({length:blocks},(_,i)=>data.slice(i*per,(i+1)*per)),checks=parts.map(p=>ecc(p,ec)),out=[];
  for(let i=0;i<per;i++)for(const p of parts)out.push(p[i]);
  for(let i=0;i<ec;i++)for(const p of checks)out.push(p[i]);
  const stream=out.map(b=>b.toString(2).padStart(8,"0")).join("");
  const base=Array.from({length:n},()=>new Array(n).fill(null)),set=(r,c,v)=>{if(r>=0&&c>=0&&r<n&&c<n)base[r][c]=v?1:0};
  for(const [r0,c0] of [[0,0],[0,n-7],[n-7,0]])for(let r=-1;r<8;r++)for(let c=-1;c<8;c++)set(r0+r,c0+c,r>=0&&r<7&&c>=0&&c<7&&(r===0||r===6||c===0||c===6||(r>1&&r<5&&c>1&&c<5)));
  if(version>1)for(let r=-2;r<3;r++)for(let c=-2;c<3;c++)set(n-7+r,n-7+c,Math.max(Math.abs(r),Math.abs(c))!==1);
  for(let i=8;i<n-8;i++){set(6,i,i%2===0);set(i,6,i%2===0)}
  const format=(m,mask)=>{
    let d=mask,rem=d<<10;for(let i=14;i>=10;i--)if(rem>>i&1)rem^=1335<<(i-10); // level M is 00
    const f=((d<<10)|rem)^21522,bit=i=>f>>i&1;
    for(let i=0;i<6;i++)m[i][8]=bit(i);m[7][8]=bit(6);m[8][8]=bit(7);m[8][7]=bit(8);for(let i=9;i<15;i++)m[8][14-i]=bit(i);
    for(let i=0;i<8;i++)m[8][n-1-i]=bit(i);for(let i=8;i<15;i++)m[n-15+i][8]=bit(i);m[n-8][8]=1;
  };
  format(base,0);
  let best=null;
  for(let k=0;k<8;k++){
    const m=base.map(row=>[...row]);let at=0,up=true;
    for(let right=n-1;right>0;right-=2){if(right===6)right--;
      for(let v=0;v<n;v++){const r=up?n-1-v:v;for(const c of [right,right-1])if(base[r][c]===null){const b=at<stream.length?+stream[at++]:0;m[r][c]=b^(MASKS[k](r,c)?1:0)}}
      up=!up}
    format(m,k);const score=penalty(m);if(!best||score<best.score)best={score,m};
  }
  return best.m;
}
// Square module grid as one string of 0/1, the format read by WBP_CompanionTrackerLink.
const bits=text=>encode(text).map(row=>row.join("")).join("");
module.exports={encode,bits};
