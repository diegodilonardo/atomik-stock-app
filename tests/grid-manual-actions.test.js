const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
function harness(status='SUCCESS'){
 const calls=[],queries=[],grid={ID_GRID:4,ID_EMPRESA:2,VERSION:3,EXPORT_PATH:'C:\\Grillas\\test.xlsx',EXPORT_STATUS:status,EMAIL_ENABLED:false,rules:{excelColumns:['model']},EMAIL_RECIPIENTS:'test@example.com'};
 const pool={request:()=>({input(){return this;},async query(q){queries.push(q);}})};
 const mocks={
 './grid-scheduler':{refreshExportPath:async()=>{}},
 '../db/pool':{sql:{Int:1,NVarChar:()=>1},getPool:async()=>pool},
 './daily-job':{withCompanyLock:async(id,work)=>{assert.equal(id,2);return work();}},
 './grid-service':{getGrid:async(id)=>{assert.equal(id,2);return grid;}},
 './company-service':{getCompany:async(id)=>({ID_EMPRESA:id})},
 './stock-rules':{queryStock:async()=>({data:[]})},
 './excel-service':{replaceSharedExcel:async()=>calls.push('generate')},
 './smtp-settings':{settings:async(id)=>{assert.equal(id,2);return {SMTP_HOST:'company2'};}},
 './grid-email':{sendGridEmail:async(company,g,smtp)=>{assert.equal(smtp.SMTP_HOST,'company2');calls.push('email');}}
 };
 const module={exports:{}};vm.runInNewContext(fs.readFileSync('src/services/grid-manual-actions.js','utf8'),{require:id=>mocks[id],module});
 return {run:module.exports.runGridAction,calls,queries};
}
test('generar manualmente no manda correo ni cambia el cron',async()=>{
 const h=harness();assert.equal((await h.run(2,4,3,'generate')).ok,true);assert.deepEqual(h.calls,['generate']);
 assert.ok(h.queries.every(q=>!q.includes('EXPORT_LAST_DATE')&&!q.includes('EXPORT_ENABLED')&&!q.includes('EXPORT_TIME')));
});
test('correo manual permite reenvío aun con envío automático desactivado',async()=>{
 const h=harness();assert.equal((await h.run(2,4,3,'email')).ok,true);assert.deepEqual(h.calls,['email']);
 assert.ok(h.queries.every(q=>!q.includes('EXPORT_LAST_DATE')));
});
test('no envía sin Excel válido ni ejecuta una versión desactualizada',async()=>{
 const h=harness('ERROR');await assert.rejects(h.run(2,4,3,'email'),/Generá/);assert.equal(h.calls.length,0);
 await assert.rejects(h.run(2,4,2,'generate'),/cambió/);
});
