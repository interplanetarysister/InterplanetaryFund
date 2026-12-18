import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {agentOperationsD1} from '../worker/services/agent-operations-d1.mjs';
import {createToolRegistry} from '../worker/services/tool-registry.js';
const sql=readFileSync(new URL('../worker/services/d1/0001_agent_operations.sql',import.meta.url),'utf8');
function setup(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON;');db.exec(sql);db.exec(sql);db.exec(readFileSync(new URL('../worker/services/d1/0002_agent_operations_retention.sql',import.meta.url),'utf8'));
 const binding={prepare(q){return {bind(...v){return {async run(){const r=db.prepare(q).run(...v);return {success:true,meta:{changes:Number(r.changes)}};}};}};}};
 const env={IFUND_AGENT_OPERATIONS_D1_ENABLED:'enabled',IFUND_AGENT_OPERATIONS_D1_COST_STATUS:'verified_free',IFUND_AGENT_OPERATIONS_DB:binding};
 return {db,env,audit:agentOperationsD1(env)};
}
test('D1 catalog mirrors 110 source declarations and stores no private payload',async()=>{
 const {db,audit}=setup();
 assert.equal(db.prepare('SELECT count(*) n FROM agent_capability_catalog').get().n,110);
 const id=await audit.start({role:'chief_of_staff',name:'campaign_add_grant',effect:'write',revision:'test-v1'});
 await audit.finish(id,'write_verified');
 const row=db.prepare('SELECT * FROM agent_call_receipts').get();
 assert.equal(row.status,'write_verified');assert.equal(row.role_id,'chief_of_staff');
 assert.ok(!Object.keys(row).some(k=>/owner|user|payload|prompt|token/.test(k)));
 await assert.rejects(audit.finish(id,'write_verified'));
 await assert.rejects(audit.start({role:'chief_of_staff',name:'execute_code',effect:'write',revision:'test-v1'}));
 await assert.rejects(audit.start({role:'chief_of_staff',name:'campaign_status',effect:'write',revision:'test-v1'}));
 db.prepare("UPDATE agent_call_daily_budget SET calls=5000").run();
 await assert.rejects(audit.start({role:'chief_of_staff',name:'campaign_status',effect:'read',revision:'test-v1'}));
 db.close();
});
test('disabled storage never writes and paid/unknown configuration fails closed',()=>{
 assert.equal(agentOperationsD1({}),undefined);
 assert.throws(()=>agentOperationsD1({IFUND_AGENT_OPERATIONS_D1_ENABLED:'enabled'}));
});
test('actual registry records only authorized operations; uncertain completion cannot retry a mutation',async()=>{
 const {db,audit}=setup();let calls=0,allow=false;
 const b={name:'manageAgentContentDraft',roles:['chief_of_staff'],effect:'write',available:true,
  implementation_revision:'test-v1',tested_revision:'test-v1',cost_status:'verified_free',
  valid_until:'2099-01-01',input_schema:{type:'object'},validateInput:i=>i,
  invoke:async()=>{calls++;return {ok:true}},verifyReceipt:()=>true,redact:r=>r};
 const registry=createToolRegistry({bindings:[b],authorize:async()=>({allowed:allow,role:'chief_of_staff',owner_id:'fixture-user',plan_level:1}),audit});
 await assert.rejects(registry.invoke('chief_of_staff',b.name,{},{}));assert.equal(calls,0);
 allow=true;assert.deepEqual(await registry.invoke('chief_of_staff',b.name,{},{}),{ok:true});
 assert.equal(db.prepare("SELECT count(*) n FROM agent_call_receipts WHERE status='write_verified'").get().n,1);
 const verifier=createToolRegistry({bindings:[{...b,verifyReceipt:()=>false}],authorize:async()=>({allowed:true,role:'chief_of_staff',owner_id:'fixture-user',plan_level:1}),audit});
 await assert.rejects(verifier.invoke('chief_of_staff',b.name,{},{}));assert.equal(calls,2);
 assert.equal(db.prepare("SELECT count(*) n FROM agent_call_receipts WHERE status='not_confirmed'").get().n,1);
 db.close();
});

test('maintenance purges only expired D1 operational metadata',async()=>{
 const {db,audit}=setup();
 const id=await audit.start({role:'chief_of_staff',name:'campaign_status',effect:'read',revision:'test-v1'});
 await audit.finish(id,'read_verified');
 db.prepare("UPDATE agent_call_receipts SET started_at=datetime('now','-31 days') WHERE call_id=?").run(id);
 db.exec("DELETE FROM agent_call_daily_budget");
 const fresh=await audit.start({role:'chief_of_staff',name:'campaign_status',effect:'read',revision:'test-v1'});
 assert.equal(db.prepare('SELECT count(*) n FROM agent_call_receipts').get().n,1);
 assert.equal(db.prepare('SELECT call_id FROM agent_call_receipts').get().call_id,fresh);
 db.close();
});
