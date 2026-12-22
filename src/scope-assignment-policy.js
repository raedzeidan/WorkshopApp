// Every printed scope row needs exactly one valid technician selection.
export function scopeAssignments(items,selections){
 if(!Array.isArray(items)||!items.length||!Array.isArray(selections)||selections.length!==items.length)return null;
 const ids=new Set(items.map(w=>w.id)),seen=new Set(),out=[];
 for(const row of selections){
  if(!row||typeof row.id!=='string'||!ids.has(row.id)||seen.has(row.id)||typeof row.employee_id!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row.employee_id))return null;
  seen.add(row.id);out.push({id:row.id,employee_id:row.employee_id});
 }
 return out;
}
