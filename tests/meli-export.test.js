const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const db=require('../src/db/pool');
const history=require('../src/services/meli-history');
const offer=require('../src/services/meli-offer');

test('MELI registra solo la primera descarga y permite recuperar sin duplicar',async t=>{
  const preview={rows:[{issues:[],code:'001'}],errors:[],totalPairs:1};
  const buffer=Buffer.from('excel');
  const stub=(obj,key,value)=>t.mock.method(obj,key,async()=>value);
  stub(db,'getPool',{request:()=>({input(){return this},query:async()=>({recordset:[]})})});
  stub(offer,'readOrder',[]);
  stub(offer,'readSources',{});
  stub(require('../src/services/fashion-master'),'loadMaster',{products:[]});
  t.mock.method(offer,'prepareProducts',()=>preview);
  stub(offer,'buildOffer',buffer);
  const record=stub(history,'record',true);
  const app=express();
  app.use((req,res,next)=>{req.company={CODIGO:'0',ID_EMPRESA:1};req.user={id:1,username:'test'};next();});
  app.use(require('../src/routes/meli-routes'));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await require('node:events').once(server,'listening');
  async function call(path,method='GET'){
    const res=await fetch('http://127.0.0.1:'+server.address().port+'/'+path,{method});
    assert.equal(res.status,200);
    return res;
  }
  const {token}=await (await call('preview','POST')).json();
  await call(token+'/template','POST');
  await call(token+'/download','HEAD');
  assert.equal(record.mock.callCount(),0);
  for(let i=0;i<2;i++)assert.equal(await (await call(token+'/download')).text(),'excel');
  assert.equal((await (await call(token+'/export-status')).json()).saved,true);
  assert.equal(record.mock.callCount(),1);
  const {op}=record.mock.calls[0].arguments[0];
  stub(history,'restore',{op,preview,buffer});
  const restored=await (await call('history/'+op.id+'/restore','POST')).json();
  assert.equal(await (await call(restored.token+'/download')).text(),'excel');
  assert.equal(record.mock.callCount(),1);
});
