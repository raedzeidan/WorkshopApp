import {parseOrder,mergeOrder} from './order-parser.js';
import {wordsFromTsv,scopeRowsFromWords,scopeRowsFromText,combineScopeRows,cleanScope} from './scope-parser.js';
import {cardGeometry,columnScope,plateFromCrop} from './card-geometry.js';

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
function cropAligned(canvas,box,slope){
 if(!box)return null;
 const width=box.right-box.left,height=box.bottom-box.top;
 if(width<10||height<5)return null;
 const scale=Math.min(4,2400/Math.max(width,height)),pad=12;
 const c=document.createElement('canvas');c.width=Math.ceil(width*scale)+2*pad;c.height=Math.ceil(height*scale)+2*pad;
 const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);
 ctx.save();ctx.beginPath();ctx.rect(pad,pad,width*scale,height*scale);ctx.clip();ctx.imageSmoothingQuality='high';
 ctx.setTransform(scale,-slope*scale,0,scale,pad-box.left*scale,pad+(-box.top+slope*canvas.width/2)*scale);
 ctx.drawImage(canvas,0,0);ctx.restore();return c;
}
export async function scanJobCard(file){
 const {createWorker,PSM}=await import('tesseract.js');
 const canvas=await prep(file);const worker=await createWorker('eng');
 const read=async(image,mode)=>{
  await worker.setParameters({tessedit_pageseg_mode:mode,preserve_interword_spaces:'1',tessedit_char_whitelist:''});
  const {data}=await worker.recognize(image,{}, {text:true,tsv:true});
  const words=wordsFromTsv(data.tsv);
  const geometry=cardGeometry(words,image.width,image.height);
  const aligned=words.map(w=>({...w,y:w.y-geometry.slope*(w.x+w.w/2-image.width/2)}));
  const {rows,table}=scopeRowsFromWords(aligned,image.width,image.height);
  return {output:parseOrder(data.text),textRows:scopeRowsFromText(data.text),rows,table,image,geometry,mode};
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
  // Full-page text can confuse neighboring rows on tilted photographs.
  // Always get an independent layout pass on the original photo.
  await add(canvas,PSM.SPARSE_TEXT);
  const layouts=passes.filter(p=>p.image.width===canvas.width&&p.image.height===canvas.height&&p.geometry.table).sort((a,b)=>Number(b.image===canvas)-Number(a.image===canvas)||Number(b.mode===PSM.SPARSE_TEXT)-Number(a.mode===PSM.SPARSE_TEXT)||b.geometry.table.anchors.length-a.geometry.table.anchors.length);
  const readCrop=async(box,slope,mode,whitelist='')=>{
   const image=cropAligned(canvas,box,slope);if(!image)return '';
   try{await worker.setParameters({tessedit_pageseg_mode:mode,preserve_interword_spaces:'0',tessedit_char_whitelist:whitelist});
    return (await worker.recognize(image,{}, {text:true})).data.text;
   }catch{return ''}
  };
  let exactScope=null;
  for(const source of layouts.slice(0,2)){
   const t=source.geometry.table;
   const numbers=await readCrop(t.num,t.slope,PSM.SINGLE_BLOCK,'0123456789');
   const descriptions=await readCrop(t.description,t.slope,PSM.SINGLE_BLOCK);
   exactScope=columnScope(numbers,descriptions,cleanScope);
   if(exactScope)break;
  }
  const fieldLayouts=passes.filter(p=>p.image===canvas).sort((a,b)=>Number(b.mode===PSM.SPARSE_TEXT)-Number(a.mode===PSM.SPARSE_TEXT)||Number(!!b.geometry.table)-Number(!!a.geometry.table));
  for(const p of fieldLayouts){
   if(!p.geometry.plate)continue;
   const plate=plateFromCrop(await readCrop(p.geometry.plate,p.geometry.slope,PSM.SINGLE_LINE,'0123456789-'));
   if(plate){output.license=plate;break}
  }
  for(const p of fieldLayouts){
   if(!p.geometry.vin)continue;
   const vin=(await readCrop(p.geometry.vin,p.geometry.slope,PSM.SINGLE_LINE,'ABCDEFGHJKLMNPRSTUVWXYZ0123456789')).replace(/\s/g,'');
   if(/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)){output.vin=vin;break}
  }
  // Choose one coherent pass rather than appending phantom rows from other passes.
  const candidates=passes.map(p=>p.rows.size?p.rows:p.textRows).filter(r=>r.size);
  output.scope=exactScope??combineScopeRows(...candidates);
  return output;
 }finally{await worker.terminate()}
}
