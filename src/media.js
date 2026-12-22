export const MAX_PHOTO_BYTES=1_500_000;
export const MAX_AUDIO_BYTES=2_500_000;
const asData=blob=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob)});
const jpeg=(canvas,quality)=>new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('INVALID_FILE')),'image/jpeg',quality));
export async function prepareAttachment(file,{imageOnly=false}={}){
 if(file.type.startsWith('audio/')&&!imageOnly){
  if(file.size>MAX_AUDIO_BYTES)throw new Error('fileTooBig');
  return {name:file.name.slice(0,128),mime:file.type,data:await asData(file)};
 }
 if(!file.type.startsWith('image/')&&!/\.(heic|heif|jpg|jpeg|png|webp)$/i.test(file.name))throw new Error('INVALID_FILE');
 // Decode at original quality; keep OCR input separate from compressed attachments.
 const url=URL.createObjectURL(file);
 try{
  const image=new Image();await new Promise((ok,fail)=>{image.onload=ok;image.onerror=()=>fail(new Error('INVALID_FILE'));image.src=url});
  let dimension=Math.min(2200,Math.max(image.naturalWidth,image.naturalHeight));
  for(let attempt=0;attempt<6;attempt++){
   const scale=Math.min(1,dimension/Math.max(image.naturalWidth,image.naturalHeight)),canvas=document.createElement('canvas');
   canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
   const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.imageSmoothingQuality='high';ctx.drawImage(image,0,0,canvas.width,canvas.height);
   for(const quality of [.88,.75,.6]){const blob=await jpeg(canvas,quality);if(blob.size<=MAX_PHOTO_BYTES)return {name:(file.name.replace(/\.[^.]+$/,'').slice(0,119)||'photo')+'.jpg',mime:'image/jpeg',data:await asData(blob)}}
   dimension*=.75;
  }
  throw new Error('fileTooBig');
 }finally{URL.revokeObjectURL(url)}
}
