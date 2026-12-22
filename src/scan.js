import {parseOrder,mergeOrder,normalizeModel} from './order-parser.js';
import {wordsFromTsv,scopeRowsFromWords,scopeRowsFromText,combineScopeRows,cleanScope} from './scope-parser.js';
import {cardGeometry,columnScope,plateFromCrop} from './card-geometry.js';
import {estimateTextAngle,rotatedBounds} from './deskew.js';
import {selectReading,cleanScanAgreement} from './scan-quality.js';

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
function trimWhitePadding(source){
 const scale=Math.min(1,850/Math.max(source.width,source.height));
 const c=document.createElement('canvas');c.width=Math.round(source.width*scale);c.height=Math.round(source.height*scale);
 const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(source,0,0,c.width,c.height);const rgba=ctx.getImageData(0,0,c.width,c.height).data;
 const cols=new Uint32Array(c.width),rows=new Uint32Array(c.height);
 for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){const i=(y*c.width+x)*4;if((rgba[i]*.299+rgba[i+1]*.587+rgba[i+2]*.114)<245){rows[y]++;cols[x]++}}
 let l=0,r=c.width-1,t=0,b=c.height-1;while(l<r&&cols[l]<c.height*.025)l++;while(r>l&&cols[r]<c.height*.025)r--;while(t<b&&rows[t]<c.width*.025)t++;while(b>t&&rows[b]<c.width*.025)b--;
 const pad=Math.min(c.width,c.height)*.025; l=Math.max(0,l-pad);r=Math.min(c.width,r+pad+1);t=Math.max(0,t-pad);b=Math.min(c.height,b+pad+1);
 if(r-l<c.width*.45||b-t<c.height*.45||(r-l>c.width*.97&&b-t>c.height*.97))return source;
 const x=Math.floor(l*source.width/c.width),y=Math.floor(t*source.height/c.height),w=Math.min(source.width-x,Math.ceil((r-l)*source.width/c.width)),h=Math.min(source.height-y,Math.ceil((b-t)*source.height/c.height));
 const out=document.createElement('canvas');out.width=w;out.height=h;out.getContext('2d').drawImage(source,x,y,w,h,0,0,w,h);return out;
}
function straighten(source){
 const scale=Math.min(1,900/Math.max(source.width,source.height));
 const small=document.createElement('canvas');small.width=Math.round(source.width*scale);small.height=Math.round(source.height*scale);
 const ctx=small.getContext('2d',{willReadFrequently:true});ctx.drawImage(source,0,0,small.width,small.height);
 const data=ctx.getImageData(0,0,small.width,small.height).data,gray=new Uint8Array(small.width*small.height);
 for(let i=0;i<gray.length;i++)gray[i]=Math.round(data[4*i]*.299+data[4*i+1]*.587+data[4*i+2]*.114);
 const estimate=estimateTextAngle(gray,small.width,small.height);
 if(!estimate.reliable||Math.abs(estimate.angle)<.6)return {canvas:source,...estimate};
 const b=rotatedBounds(source.width,source.height,-estimate.angle);
 const c=document.createElement('canvas');c.width=b.width;c.height=b.height;
 const out=c.getContext('2d');out.fillStyle='white';out.fillRect(0,0,c.width,c.height);out.translate(c.width/2,c.height/2);out.rotate(b.r);out.imageSmoothingQuality='high';out.drawImage(source,-source.width/2,-source.height/2);
 return {canvas:trimWhitePadding(c),...estimate};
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
// Initialize the OCR engine while the camera is being opened. Reuse it for
// subsequent scans; serialize access and release memory after inactivity.
let engine=null,idleTimer=null,scanning=false,queue=Promise.resolve();
function releaseLater(){
 clearTimeout(idleTimer);
 if(!engine||scanning)return;
 idleTimer=setTimeout(()=>{const old=engine;engine=null;old?.then(x=>x.worker.terminate()).catch(()=>{})},90000);
}
export function warmScanner(){
 clearTimeout(idleTimer);
 if(!engine){
  const pending=import('tesseract.js').then(async({createWorker,PSM})=>({worker:await createWorker('eng'),PSM}));
  engine=pending;
  pending.then(()=>{if(engine===pending)releaseLater()},()=>{if(engine===pending)engine=null});
 }else releaseLater();
 return engine;
}
export function scanJobCard(file){
 const job=queue.then(async()=>{
  scanning=true;clearTimeout(idleTimer);
  try{return await scanJobCardInner(file)}finally{scanning=false;releaseLater()}
 });
 queue=job.catch(()=>{});
 return job;
}
async function scanJobCardInner(file){
 const ready=warmScanner();
 const original=await prep(file),corrected=straighten(original),canvas=corrected.canvas;const {worker,PSM}=await ready;
 const read=async(image,mode,base)=>{
  await worker.setParameters({tessedit_pageseg_mode:mode,preserve_interword_spaces:'1',tessedit_char_whitelist:''});
  const {data}=await worker.recognize(image,{}, {text:true,tsv:true});
  const words=wordsFromTsv(data.tsv);
  const geometry=cardGeometry(words,image.width,image.height);
  const aligned=words.map(w=>({...w,y:w.y-geometry.slope*(w.x+w.w/2-image.width/2)}));
  const {rows,table}=scopeRowsFromWords(aligned,image.width,image.height);
  return {output:parseOrder(data.text),textRows:scopeRowsFromText(data.text),rows,table,image,geometry,mode,base,confidence:data.confidence};
 };
 try{
  let output={order_number:'',vin:'',make:'',model:'',license:'',mileage:'',scope:[]},passes=[];
  const add=async(image,mode,base=image)=>{try{const pass=await read(image,mode,base);passes.push(pass);output=mergeOrder(output,pass.output);return pass}catch{return null}};
  const fieldsComplete=()=>['order_number','vin','license','make','model','mileage'].every(k=>output[k]);
  const layoutComplete=()=>passes.some(p=>p.geometry.table&&p.geometry.plate&&p.geometry.vin);
  // Read the corrected photograph and an independent contrast/layout pass.
  await add(canvas,PSM.SPARSE_TEXT);
  await add(isolateDarkPrint(canvas),PSM.SINGLE_BLOCK,canvas);
  if(!fieldsComplete()||!layoutComplete())await add(canvas,PSM.AUTO);
  // Preserve the original view as a fallback for perspective distortion or
  // details that were blurred slightly by rotation.
  const reliable=passes.filter(p=>p.confidence>=88&&p.geometry.table&&p.geometry.plate&&p.geometry.vin);
  const agreeing=cleanScanAgreement(reliable);
  if(original!==canvas&&(!agreeing||Math.abs(corrected.angle)>=3))await add(original,PSM.SPARSE_TEXT);
  if(!fieldsComplete()||!layoutComplete())await add(original,PSM.SINGLE_BLOCK);
  if(!passes.length)throw new Error('OCR failed');
  const layouts=passes.filter(p=>p.geometry.table).sort((a,b)=>Number(b.image===canvas)-Number(a.image===canvas)||Number(b.image===b.base)-Number(a.image===a.base)||b.geometry.table.anchors.length-a.geometry.table.anchors.length);
  const readCrop=async(p,box,slope,mode,whitelist='',enhance=false)=>{
   let image=cropAligned(p.base,box,slope);if(!image)return {text:'',confidence:0};
   if(enhance)image=isolateDarkPrint(image);
   try{await worker.setParameters({tessedit_pageseg_mode:mode,preserve_interword_spaces:'0',tessedit_char_whitelist:whitelist});
    const {data}=await worker.recognize(image,{}, {text:true});return {text:data.text,confidence:data.confidence};
   }catch{return {text:'',confidence:0}}
  };
  const scopeReads=[];
  for(const source of layouts.slice(0,3)){
   const t=source.geometry.table;
   const numbers=await readCrop(source,t.num,t.slope,PSM.SINGLE_BLOCK,'0123456789');
   const descriptions=await readCrop(source,t.description,t.slope,PSM.SINGLE_BLOCK);
   const value=columnScope(numbers.text,descriptions.text,cleanScope);
   if(value)scopeReads.push({value,confidence:Math.min(numbers.confidence,descriptions.confidence),targeted:true});
   if(scopeReads.length&&scopeReads[0].confidence>=89&&t.anchors.length===scopeReads[0].value.length&&Math.abs(corrected.angle)<5)break;
  }
  const review=new Set();
  if(scopeReads.length){
   const picked=selectReading(scopeReads);output.scope=picked.value;if(picked.review)review.add('scope');
  }else{
   const candidates=passes.map(p=>p.rows.size?p.rows:p.textRows).filter(r=>r.size);
   output.scope=combineScopeRows(...candidates);review.add('scope');
  }
  const fieldLayouts=passes.filter(p=>p.geometry.plate||p.geometry.vin).sort((a,b)=>Number(b.image===canvas)-Number(a.image===canvas)||Number(b.image===b.base)-Number(a.image===a.base)||Number(!!b.geometry.table)-Number(!!a.geometry.table));
  for(const [key,whitelist,parse] of [
   ['license','0123456789-',plateFromCrop],
   ['vin','ABCDEFGHJKLMNPRSTUVWXYZ0123456789',text=>{const v=text.replace(/\s/g,'');return /^[A-HJ-NPR-Z0-9]{17}$/.test(v)?v:''}]
  ]){
   const reads=passes.filter(p=>p.output[key]).map(p=>({value:p.output[key],confidence:Math.min(79,p.confidence||0)}));
   let first=null;
   for(const p of fieldLayouts.slice(0,3)){
    const box=p.geometry[key==='license'?'plate':'vin'];if(!box)continue;
    const r=await readCrop(p,box,p.geometry.fieldSlope??p.geometry.slope,PSM.SINGLE_LINE,whitelist);
    let value=parse(r.text),confidence=r.confidence;
    if(!value){const second=await readCrop(p,box,p.geometry.fieldSlope??p.geometry.slope,PSM.SINGLE_WORD,whitelist,true);value=parse(second.text);confidence=second.confidence;}
    if(!value)continue;
    reads.push({value,confidence,targeted:true});first??={p,box,value};
    if(reads.filter(c=>c.targeted&&c.value===value).length>=2)break;
    // On a clean agreeing read there is no need for another targeted pass.
    if(confidence>=92&&reads.every(c=>c.value===value))break;
   }
   if(first&&reads.filter(c=>c.targeted&&c.value===first.value).length<2&&reads.some(c=>c.value!==first.value)){
    const r=await readCrop(first.p,first.box,first.p.geometry.fieldSlope??first.p.geometry.slope,PSM.SINGLE_LINE,whitelist,true);
    const value=parse(r.text);if(value)reads.push({value,confidence:r.confidence,targeted:true});
   }
   const picked=selectReading(reads);output[key]=picked.value||'';if(picked.review||!reads.some(r=>r.targeted))review.add(key);
  }
  for(const key of ['order_number','mileage','make','model']){
   const readings=passes.filter(p=>p.output[key]).map(p=>({value:p.output[key],confidence:p.confidence||0}));
   if(key==='model'){
    for(const pass of passes.filter(p=>p.geometry.model).slice(0,2)){
     const r=await readCrop(pass,pass.geometry.model,pass.geometry.fieldSlope,PSM.SINGLE_LINE);
     const value=normalizeModel(r.text,output.make);
     if(value&&value.length<=120&&/[A-Za-z]/.test(value)&&! /\b(?:model description|mileage|vin)\b/i.test(value))readings.push({value,confidence:r.confidence,targeted:true});
    }
   }
   const picked=selectReading(readings);output[key]=picked.value||'';if(picked.review)review.add(key);
  }
  output.model=normalizeModel(output.model,output.make);
  return {...output,reviewFields:[...review]};
 }catch(e){const old=engine;engine=null;clearTimeout(idleTimer);await old?.then(x=>x.worker.terminate()).catch(()=>{});throw e}
}
