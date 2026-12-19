import {parseOrder,mergeOrder} from './order-parser.js';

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
export async function scanJobCard(file){
 const {createWorker,PSM}=await import('tesseract.js');
 const canvas=await prep(file);const worker=await createWorker('eng');
 try{
  await worker.setParameters({tessedit_pageseg_mode:PSM.SINGLE_BLOCK,preserve_interword_spaces:'1'});
  const first=await worker.recognize(canvas);let output=parseOrder(first.data.text);
  // Avoid running two expensive OCR passes when the first found all fields.
  if(['order_number','vin','license','make','model','mileage'].every(k=>output[k])&&output.scope.length)return output;
  // A second layout pass helps with column separation and faint text.
  await worker.setParameters({tessedit_pageseg_mode:PSM.AUTO,preserve_interword_spaces:'1'});
  const enhanced=await prep(file,true);const second=await worker.recognize(enhanced);output=mergeOrder(output,parseOrder(second.data.text));
  return output;
 }finally{await worker.terminate()}
}
