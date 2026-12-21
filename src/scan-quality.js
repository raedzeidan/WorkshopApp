// Independent reads are evidence, not certainty. Never silently accept
// conflicting plausible values or claim a field is verified from OCR alone.
const normalize=v=>Array.isArray(v)?v.map(s=>s.toLowerCase().replace(/\s+/g,' ').trim()).join('\n'):String(v??'').trim().toUpperCase();
export function selectReading(candidates,{minimum=78}={}){
 const valid=candidates.filter(c=>normalize(c.value));
 if(!valid.length)return {value:null,review:true};
 const groups=new Map();
 for(const c of valid){const key=normalize(c.value),group=groups.get(key)||[];group.push(c);groups.set(key,group)}
 const rank=group=>Math.max(...group.map(c=>c.confidence||0))+Math.min(24,(group.length-1)*12)+(group.some(c=>c.targeted)?12:0);
 const groupsSorted=[...groups.values()].sort((a,b)=>rank(b)-rank(a));
 const best=groupsSorted[0],winner=[...best].sort((a,b)=>Number(!!b.targeted)-Number(!!a.targeted)||(b.confidence||0)-(a.confidence||0))[0];
 const independent=best.filter(c=>c.targeted).length;
 const targetedConflict=groupsSorted.slice(1).some(group=>group.some(c=>c.targeted));
 return {value:winner.value,review:targetedConflict||groups.size>1&&independent<2||Math.max(...best.map(c=>c.confidence||0))<minimum};
}
