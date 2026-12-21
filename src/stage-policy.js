// The workflow remains sequential; intake and archiving are not editable milestones.
export const canOverrideStages=role=>role==='manager'||role==='admin';
export function workflowStages(waiting=false){
 const stages=[
  {key:'stageHandover',status:'workshop'},
  {key:'stageAssigned',status:'assigned'},
  {key:'stageStarted',status:'in_progress'},
  {key:'stageWorkFinished',status:'leader_review'},
  {key:'stageLeaderReviewed',status:'quality'},
  {key:'stageQualityPassed',status:waiting?'ready':'washing'},
  ...(!waiting?[{key:'stageWashingDone',status:'ready'}]:[]),
  {key:'stageDelivered',status:'delivered'}
 ];
 return stages;
}
export function stageIndex(status,waiting=false){
 if(status==='received')return -1;
 return workflowStages(waiting).findIndex(s=>s.status===status);
}
export function stageSelection(status,waiting,index,checked){
 const stages=workflowStages(waiting);
 if(!Number.isInteger(index)||index<0||index>=stages.length)return status;
 return checked?stages[index].status:index===0?'received':stages[index-1].status;
}
export function canTargetStage(status,waiting){
 return status==='received'||workflowStages(waiting).some(s=>s.status===status);
}
export const requiresAssignment=status=>['assigned','in_progress'].includes(status);
export function reopenAssignments(from,to,waiting){
 return stageIndex(to,waiting)<stageIndex(from,waiting)&&stageIndex(to,waiting)<=stageIndex('in_progress',waiting);
}
