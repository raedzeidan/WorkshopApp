import {parseOrder,mergeOrder} from './order-parser.js';
import {wordsFromTsv,scopeRowsFromWords,scopeRowsFromText,combineScopeRows,scopeLineBounds,cleanScope} from './scope-parser.js';

async function prep(file,enhance=false){
 const url=URL.createObjectURL(file);
 try{
  const image=new Image();await new Promise((ok,fail)=>{image.onload=ok;image.onerror=fail;image.src=url});
  const scale=enhance?Math.min(2.5,2400/Math.max(image.naturalWidth,image.naturalHeight)):Math.min(1,2200/Math.max(image.naturalWidth,image.naturalHeight));
  const c=document.createElement('canvas');c.width=Math.round(image.naturalWidth*scale);c.height=Math.round(image.naturalHeight*scale);
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.imageSmoothingQuality='high';ctx.drawImage(image,0,0,c.width,c.height);
  if(!enhance)return c;
  const img=ctx.getImageData(0,0,c.width,c.height),d=img.data;
  const hist=new Uint32Array(256);for(let i=0;i<d.length;i+=4){const v=(d[i]*.299+d[i+1]*.587+d[i+2]*.114)|0;hist[v]++}
  let low=0,high=255,n=0;while(low<250&&(n+=hist[low])<c.width*c.height*.025)low++;n=0;while(high>low+1&&(n+=hist[high])<c.width*c.height*.025)high--;
  const stretch=255/Math.max(50,high-low);
  for(let i=0;i<d.length;i+=4){const v=Math.min(255,Math.max(0,((d[i]*.299+d[i+1]*.587+d[i+2]*.114)-low)*stretch));d[i]=d[i+1]=d[i+2]=v}
  ctx.putImageData(img,0,0);return c;
 }finally{URL.revokeObjectURL(url)}
}
function isolateDarkPrint(source){
 const c=document.createElement('canvas');c.width=source.width;c.height=source.height;
 const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(source,0,0);
 const pixels=ctx.getImageData(0,0,c.width,c.height),d=pixels.data,hist=new Uint32Array(256);
 for(let i=0;i<d.length;i+=4)hist[(d[i]*.299+d[i+1]*.587+d[i+2]*.114)|0]++;
 let median=0,n=0;while(median<255&&(n+=hist[median])<c.width*c.height*.5)median++;
 const threshold=Math.max(90,Math.min(135,Math.round(median*.5)));
 for(let i=0;i<d.length;i+=4){const value=(d[i]*.299+d[i+1]*.587+d[i+2]*.114)<=threshold?0:255;d[i]=d[i+1]=d[i+2]=value;}
 ctx.putImageData(pixels,0,0);return c;
}
function cropTable(canvas,table){
 const width=table.right-table.left,height=table.bottom-table.top;
 if(width<30||height<8)return null;
 const scale=Math.min(4,2400/Math.max(width,height));
 const c=document.createElement('canvas');c.width=Math.round(width*scale);c.height=Math.round(height*scale);
 const ctx=c.getContext('2d');ctx.imageSmoothingQuality='high';ctx.drawImage(canvas,table.left,table.top,width,height,0,0,c.width,c.height);return c;
}
export async function scanJobCard(file){
 const {createWorker,PSM}=await import('tesseract.js');
 const canvas=await prep(file);const worker=await createWorker('eng');
 const read=async(image,mode)=>{
  await worker.setParameters({tessedit_pageseg_mode:mode,preserve_interword_spaces:'1'});
  const {data}=await worker.recognize(image,{}, {text:true,tsv:true});
  const {rows,table}=scopeRowsFromWords(wordsFromTsv(data.tsv),image.width,image.height);
  return {output:parseOrder(data.text),textRows:scopeRowsFromText(data.text),rows,table,image};
 };
 try{
  let output={order_number:'',vin:'',make:'',model:'',license:'',mileage:'',scope:[]},passes=[];
  const add=async(image,mode)=>{try{const pass=await read(image,mode);passes.push(pass);output=mergeOrder(output,pass.output);return pass}catch{return null}};
  const fieldsComplete=()=>['order_number','vin','license','make','model','mileage'].every(k=>output[k]);
  const scopeComplete=()=>passes.some(p=>p.table?.anchors.length&&p.rows.size===p.table.anchors.length);
  // Suppress faint reverse-side printing and ruled-paper artifacts first.
  await add(isolateDarkPrint(canvas),PSM.SINGLE_BLOCK);
  // A raw image pass preserves information lost by thresholding.
  if(!scopeComplete()||!fieldsComplete())await add(canvas,PSM.SINGLE_BLOCK);
  if(!scopeComplete()||!fieldsComplete())await add(canvas,PSM.AUTO);
  if(!scopeComplete()||!fieldsComplete())await add(await prep(file,true),PSM.SPARSE_TEXT);
  if(!passes.length)throw new Error('OCR failed');
  const source=passes.filter(p=>p.table?.anchors.length).sort((a,b)=>b.table.anchors.length-a.table.anchors.length||b.rows.size-a.rows.size)[0];
  const lineRows=new Map();
  const spatial=passes.map(p=>p.rows).sort((a,b)=>b.size-a.size);
  if(source){
   // Each printed number gets a tightly bounded single-line OCR pass on the
   // original photograph. Do not include Qty/UoM, the footer, or other rows.
   const bounds=scopeLineBounds(source.table,source.image.width,source.image.height);
   const raw=canvas,fx=raw.width/source.image.width,fy=raw.height/source.image.height;
   for(const b of bounds.slice(0,20)){
    // Do not replace a clean, geometrically matched task with a potentially
    // clipped crop; re-read only missing or clearly garbled rows.
    const current=spatial.map(rows=>rows.get(b.number)).find(Boolean);
    if(current&&/[\p{L}]{2,}/u.test(current)&&!/[=~|]{1,}|[\p{L}]{20,}/u.test(current))continue;
    const crop=cropTable(raw,{left:Math.floor(b.left*fx),right:Math.min(raw.width,Math.ceil(b.right*fx)),top:Math.floor(b.top*fy),bottom:Math.min(raw.height,Math.ceil(b.bottom*fy))});
    if(!crop)continue;
    try{
     await worker.setParameters({tessedit_pageseg_mode:PSM.SINGLE_LINE,preserve_interword_spaces:'0'});
     const {data}=await worker.recognize(crop,{}, {text:true});
     const desc=cleanScope(data.text.replace(/\n/g,' '));
     // Prefer the tightly cropped line if usable; if not, keep full-page OCR.
     if(/[\p{L}]{2,}/u.test(desc)&&desc.length>=5)lineRows.set(b.number,desc);
    }catch{/* Keep earlier results if a particular crop fails. */}
   }
  }
  output.scope=combineScopeRows(lineRows,...spatial,...passes.map(p=>p.textRows));
  return output;
 }finally{await worker.terminate()}
}
