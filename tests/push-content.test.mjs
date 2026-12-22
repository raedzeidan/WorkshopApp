import test from 'node:test';
import assert from 'node:assert/strict';
import {pushContent,testPushContent} from '../server/push-content.mjs';
const vehicle={license:'12-34567',order_number:'SO123456',make:'Audi',model:'A6'};
test('push identifies the vehicle and new stage in English and Arabic',()=>{
 assert.deepEqual(pushContent({...vehicle,lang:'en',event:'release',status:'washing'}),{title:'12-34567 · Sent to wash',body:'Status: Washing · SO123456 · Audi A6'});
 assert.deepEqual(pushContent({...vehicle,lang:'ar',event:'release',status:'ready'}),{title:'12-34567 · جاهزة للتسليم',body:'الحالة: جاهزة للتسليم · SO123456 · Audi A6'});
});
test('partial technician finish does not falsely claim final check',()=>{
 assert.match(pushContent({...vehicle,event:'finish',status:'in_progress'}).title,/Technician finished/);
 assert.match(pushContent({...vehicle,event:'finish',status:'quality'}).title,/Sent to final check/);
});
test('additional work and stage correction never expose private notes',()=>{
 for(const event of ['finding','support','stage_override','task_done']){
  const payload=pushContent({...vehicle,event,status:'assigned',detail:'PRIVATE CUSTOMER NAME OR NOTE',vin:'PRIVATEVIN'});
  assert.doesNotMatch(JSON.stringify(payload),/PRIVATE/);
  assert.match(payload.title,/12-34567/);
 }
});
test('appointments and test push contain clearly identified non-vehicle events',()=>{
 assert.deepEqual(pushContent({lang:'en',event:'appointments_published',detail:'2026-12-23'}),{title:'Appointments updated',body:'Appointments for 2026-12-23'});
 assert.match(testPushContent('ar').title,/^تجريبي:/);
 assert.match(testPushContent('en').title,/^Test:/);
});
