// Delegation only transfers the additional-work review duty, no other manager privileges.
export function canReviewAdditionalWork(user,delegation){
 return !!user&&(delegation?.delegate_id?user.role==='leader'&&user.id===delegation.delegate_id:user.role==='manager');
}
export function canSeeReviewQueue(user,delegation){
 return !!user&&(user.role==='manager'||canReviewAdditionalWork(user,delegation));
}
export function reviewRecipients(employees,advisorId,delegation,actorId){
 return employees.filter(e=>e.active&&e.id!==actorId&&(e.id===advisorId||canReviewAdditionalWork(e,delegation))).map(e=>e.id);
}
