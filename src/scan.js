import {parseOrder,mergeOrder} from './order-parser.js';
import {wordsFromTsv,scopeRowsFromWords,scopeRowsFromText,combineScopeRows} from './scope-parser.js';

async function prep(file,enhance=false){
 const url=URL.createObjectURL(file);
 try{
  const image=new Image();image.src=url;await new Promise((ok,fail)=>{image.onload=ok;image.onerror=fail});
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
function cropTable(canvas,table){
 const width=table.right-table.left,height=table.bottom-table.top;
 if(width<30||height<30)return null;
 const scale=Math.min(2.6,2400/Math.max(width,height));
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
  const first=await read(canvas,PSM.SINGLE_BLOCK);let output=first.output,passes=[first];
  // Preserve fields already recognized. A dedicated scope pass is never skipped.
  if(!first.table||!['order_number','vin','license','make','model','mileage'].every(k=>output[k])){
   const enhanced=await prep(file,true);const second=await read(enhanced,PSM.AUTO);passes.push(second);output=mergeOrder(output,second.output);
  }
  const source=passes.filter(p=>p.table).sort((a,b)=>b.rows.size-a.rows.size)[0];
  if(source){
   const crop=cropTable(source.image,source.table);
   if(crop){try{passes.push(await read(crop,PSM.SINGLE_BLOCK))}catch{/* Preserve successfully extracted data from the full image. */}}
  }
  // Match by printed row number, retain each genuine task once and in document order.
  const spatial=passes.map(p=>p.rows).sort((a,b)=>b.size-a.size);
  output.scope=combineScopeRows(...spatial,...passes.map(p=>p.textRows));
  return output;
 }finally{await worker.terminate()}
}
