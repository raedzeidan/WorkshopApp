// Estimate document rotation from the printed text itself, not the paper edges.
// Sparse ink pixels vote for horizontal text baselines; paper borders, shadows,
// and other dark objects are suppressed by an adaptive brightness threshold.
export function estimateTextAngle(gray,width,height){
 const left=Math.floor(width*.09),right=Math.ceil(width*.91),top=Math.floor(height*.12),bottom=Math.ceil(height*.86);
 const hist=new Uint32Array(256);
 for(let y=top;y<bottom;y+=2)for(let x=left;x<right;x+=2)hist[gray[y*width+x]]++;
 let median=0,sum=0,total=hist.reduce((a,b)=>a+b,0);while(median<255&&(sum+=hist[median])<total*.5)median++;
 const threshold=Math.min(165,Math.max(45,median*.77));
 const xs=[],ys=[];
 for(let y=top+2;y<bottom-2;y++)for(let x=left+2;x<right-2;x++){
  const i=y*width+x,v=gray[i];
  if(v<threshold&&Math.max(gray[i-width*2],gray[i+width*2])>v+20){xs.push(x-width/2);ys.push(y)}
 }
 if(xs.length<200)return {angle:0,reliable:false};
 const offset=Math.ceil(width*.24)+4,bins=new Float64Array(height+offset*2+4);
 // Linear bin interpolation avoids favoring exactly horizontal pixel rows.
 const score=angle=>{bins.fill(0);const slope=Math.tan(angle*Math.PI/180);for(let i=0;i<xs.length;i++){const p=ys[i]-slope*xs[i]+offset,j=Math.floor(p),f=p-j;bins[j]+=1-f;bins[j+1]+=f;}let energy=0;for(let j=1;j<bins.length-1;j++){const v=(bins[j-1]+2*bins[j]+bins[j+1])/4;energy+=v*v}return energy;};
 let best=0,value=score(0),zero=value;
 for(let angle=-22;angle<=22;angle+=.5){const v=score(angle);if(v>value){value=v;best=angle}}
 const coarse=best;for(let angle=coarse-.5;angle<=coarse+.51;angle+=.1){const v=score(angle);if(v>value){value=v;best=angle}}
 // A flat score indicates a photo without enough readable aligned text.
 const distant=Math.max(score(best-3),score(best+3));
 const reliable=value>distant*1.06;
 return {angle:reliable&&value>zero*1.013?Math.round(best*10)/10:0,reliable};
}
export function rotatedBounds(width,height,angle){
 const r=angle*Math.PI/180,c=Math.cos(r),s=Math.sin(r);
 return {width:Math.ceil(Math.abs(width*c)+Math.abs(height*s)),height:Math.ceil(Math.abs(width*s)+Math.abs(height*c)),r};
}
