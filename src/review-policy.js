// Delegation is a notification copy, not a review handoff.
export function additionalWorkRecipients(employees,advisorId,delegation,actorId){
 return employees.filter(e=>e.active&&e.id!==actorId&&(e.role==='manager'||e.id===advisorId||e.role==='leader'&&e.id===delegation?.delegate_id)).map(e=>e.id);
}
// Managers can record work directly at any active vehicle stage; technicians
// retain their original assigned/in-progress creation window.
export function canAddAdditionalWork(role,status){
 return role==='manager'
  ? ['received','workshop','assigned','in_progress','leader_review','quality','washing','ready'].includes(status)
  : role==='technician'&&['assigned','in_progress'].includes(status);
}
