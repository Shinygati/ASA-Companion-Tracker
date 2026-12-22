"use strict";
// Maps that are really several maps on top of each other. Genesis keeps its ocean high above the other biomes, at the same coordinates
// and almost three times as wide, so the page shows one of them at a time. The edges come from the game's own minimap data.
const LIFT=1000; // the mod adds this to the first number of a resource square in the upper part; no map is that wide
const PARTS={genesis:[
  {id:"main",name:"Main map",image:"Genesis",below:115000,minX:-410000,maxX:410000,minY:-410000,maxY:410000},
  {id:"ocean",name:"Ocean",image:"GenesisOcean",above:115000,minX:-1107500,maxX:1107500,minY:-1107500,maxY:1107500}]};
const parts=map=>PARTS[String(map||"").toLowerCase().replace(/_wp$/,"")]||null;
const inPart=(part,z)=>!part||!Number.isFinite(z)||(part.above===undefined||z>=part.above)&&(part.below===undefined||z<part.below);
// A resource square: its real place, and whether it belongs to the upper part.
function square(key){const [x,y]=key.split(",").map(Number);return x>LIFT/2?{x:x-LIFT,y,up:true}:{x,y,up:false}}
// Where each part lies in the map's GPS, in percent.
function views(map,bounds,has){
  const list=parts(map),w=bounds&&bounds.maxX-bounds.minX,h=bounds&&bounds.maxY-bounds.minY;if(!list||!(w>0)||!(h>0))return null;
  return list.map(p=>({id:p.id,name:p.name,image:has(p.image),above:p.above,below:p.below,left:100*(p.minX-bounds.minX)/w,top:100*(p.minY-bounds.minY)/h,width:100*(p.maxX-p.minX)/w,height:100*(p.maxY-p.minY)/h}));
}
module.exports={parts,inPart,square,views,LIFT};
