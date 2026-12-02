const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
test('actualización automática cada diez minutos incluye stock y moda y aísla errores',async()=>{
 let scheduled,cronValue,imports=[],masters=[];
 const companies=[{ID_EMPRESA:1,SOURCE_FILE:'a',fashion:true},{ID_EMPRESA:2,fashion:true}];
 const pool={request:()=>({query:async()=>({recordset:companies})})};
 class Connection{async connect(){} request(){return {input(){return this},query:async()=>({recordset:[{RESULT:0}]})}} async close(){}}
 const mocks={
 'node-cron':{schedule:(value,fn)=>{cronValue=value;scheduled=fn}},
 '../config/env':{timezone:'America/Argentina/Buenos_Aires',stock:{cron:'0 7 * * *'}},
 '../db/pool':{getPool:async()=>pool,connectionConfig:()=>({}),sql:{ConnectionPool:Connection,NVarChar:()=>{},Int:1}},
 './import-service':{importStock:async({companyId})=>{imports.push(companyId);throw Error('offline');}},
 '../utils/logger':{info(){},error(){}},
 './fashion-source':{fashionEnabled:c=>c.fashion},
 './fashion-master':{loadMaster:async(force,c)=>{assert.equal(force,true);masters.push(c.ID_EMPRESA);}}
 };
 const context={require:id=>mocks[id],module:{exports:{}},setTimeout:()=>({unref(){}}),Intl,Date};
 vm.runInNewContext(fs.readFileSync('src/services/daily-job.js','utf8'),context);
 context.module.exports.startDailyJob();assert.equal(cronValue,'*/10 * * * *');
 await scheduled();assert.deepEqual(imports,[1]);assert.deepEqual(masters,[1,2]);
});
