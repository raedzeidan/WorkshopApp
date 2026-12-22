// Only operational identifiers are exposed on the lock screen: no customer
// details, VIN, diagnostic notes, photos, or voice recordings.
const events={
 received:['New vehicle','سيارة جديدة'],
 handover:['Workshop received','استلمت الورشة السيارة'],
 assigned:['Assigned to technician','تم التعيين للفني'],
 start:['Work started','بدأ العمل'],
 task_done:['Work item completed','تم إنجاز بند عمل'],
 task_reopened:['Work item reopened','إعادة فتح بند عمل'],
 finding:['Additional work reported','تمت إضافة أعمال إضافية'],
 finding_reviewed:['Additional work updated','تم تحديث الأعمال الإضافية'],
 support:['Technical support requested','طلب دعم فني'],
 support_accepted:['Technical support accepted','تم قبول طلب الدعم الفني'],
 finish:['Technician finished','أنهى الفني العمل'],
 quality:['Sent to final check','أرسلت للفحص النهائي'],
 return:['Final check failed · returned','لم تجتز الفحص النهائي · أعيدت'],
 rework:['Returned for rework','أعيدت لاستكمال العمل'],
 release:['Final check passed','اجتازت الفحص النهائي'],
 washed:['Washing completed','تم الغسيل'],
 deliver:['Delivered','تم التسليم'],
 waiting_changed:['Customer waiting updated','تم تحديث انتظار العميل'],
 stage_override:['Stage corrected','تم تعديل المرحلة'],
 employee_assignment_withdrawn:['Assignment withdrawn','تم سحب تعيين الفني'],
 archived:['Vehicle removed','تمت إزالة السيارة'],
 appointments_published:['Appointments updated','تم تحديث المواعيد']
};
const statuses={
 received:['New','جديدة'],workshop:['Workshop received','استلمتها الورشة'],
 assigned:['Assigned','معيّنة للفني'],in_progress:['Work in progress','قيد العمل'],
 leader_review:['Awaiting inspection','بانتظار الفحص'],quality:['Final check','الفحص النهائي'],
 washing:['Washing','الغسيل'],ready:['Ready for delivery','جاهزة للتسليم'],
 delivered:['Delivered','تم التسليم'],archived:['Removed','تمت الإزالة']
};
const clean=(value,max)=>String(value??'').replace(/[\s\u202a-\u202e\u2066-\u2069]+/g,' ').trim().slice(0,max);
export function pushContent(row){
 const i=row.lang==='ar'?1:0, ar=i===1;
 let label=events[row.event]?.[i]??(ar?'تحديث أمر العمل':'Job updated');
 if(row.event==='appointments_published'){
  const day=/^\d{4}-\d{2}-\d{2}$/.test(row.detail??'')?row.detail:'';
  return {title:label,body:day?(ar?'مواعيد '+day:'Appointments for '+day):(ar?'تم تحديث مواعيد الورشة':'Workshop appointment counts updated')};
 }
 // Use the committed stage at the time of the event, not a guessed destination.
 const status=statuses[row.status]?.[i];
 if(row.event==='finish'&&row.status==='quality')label=events.quality[i];
 if(row.event==='release'&&row.status==='washing')label=ar?'أرسلت للغسيل':'Sent to wash';
 if(row.event==='release'&&row.status==='ready')label=ar?'جاهزة للتسليم':'Ready for delivery';
 if(row.event==='waiting_changed'&&['on','off'].includes(row.detail))label=row.detail==='on'?(ar?'العميل ينتظر':'Customer waiting: on'):(ar?'العميل لا ينتظر':'Customer waiting: off');
 const plate=clean(row.license,32),order=clean(row.order_number,24);
 const model=[clean(row.make,24),clean(row.model,64)].filter(Boolean).join(' ');
 const title=[plate||order,label].filter(Boolean).join(' · ');
 const body=[status&&(ar?'الحالة: ':'Status: ')+status,order,model].filter(Boolean).join(' · ');
 return {title,body:body||(ar?'افتح التطبيق للتفاصيل':'Open the app for details')};
}
export function testPushContent(lang){
 const sample=pushContent({lang,event:'release',status:'washing',license:'12-34567',order_number:'SO123456',make:'Audi',model:'A6'});
 return {title:(lang==='ar'?'تجريبي: ':'Test: ')+sample.title,body:sample.body};
}
