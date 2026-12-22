const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const source=require('node:fs').readFileSync('public/js/app.js','utf8');
const grid={ID_GRID:15,VERSION:2,EXPORT_FINISHED_AT:'anterior'};
function run(action,states=[]){
  const api=async(url,options)=>{
    if(options){
      assert.equal(options.timeoutMs,action==='generate'?900000:180000);
      assert.equal(options.method,'POST');
      throw new DOMException('signal timed out','TimeoutError');
    }
    assert.equal(url,'/api/grids/15');
    return states.shift();
  };
  return vm.runInNewContext(source.slice(source.indexOf('async function requestGridAction'),source.indexOf('for(const [button,action]'))+
    '\nrequestGridAction(selectedGrid,action)',{api,selectedGrid:grid,action,setTimeout:fn=>fn()});
}
test('recupera el resultado del servidor tras perder la respuesta',async()=>{
  const result=await run('generate',[{...grid,EXPORT_STATUS:'RUNNING'},{...grid,EXPORT_STATUS:'SUCCESS',EXPORT_FINISHED_AT:'nuevo'}]);
  assert.equal(result.ok,true);
});
test('no confunde una generación anterior con la actual ni reenvía correo',async()=>{
  await assert.rejects(run('generate',[{...grid,EXPORT_STATUS:'SUCCESS'}]),/No se pudo confirmar/);
  await assert.rejects(run('email'),/interrumpió/);
});
test('el guardado solo reintenta bloqueos confirmados y conserva la configuración',async()=>{
  const code=source.slice(source.indexOf('async function saveWhenAvailable'),source.indexOf('async function saveSchedule()'));
  const payload={version:2,emailEnabled:true,emailSubject:'Stock',emailFormat:'pdf'};
  const calls=[];
  const context=vm.createContext({selectedGrid:grid,payload,$:()=>({}),setTimeout:fn=>fn()});
  const save=()=>vm.runInContext(code+'\nsaveWhenAvailable(selectedGrid,payload)',context);
  context.api=async(url,options)=>{
    calls.push([url,options.method,options.body]);
    if(calls.length<3)throw Object.assign(new Error('en curso'),{status:423});
    return 'ok';
  };
  assert.equal(await save(),'ok');
  assert.deepEqual(calls,Array(3).fill(['/api/grids/15/schedule','PUT',JSON.stringify(payload)]));
  for(const status of [409,403,500,undefined]){
    let count=0;
    context.api=async()=>{count++;throw Object.assign(new Error('fallo'),{status});};
    await assert.rejects(save(),/fallo/);
    assert.equal(count,1);
  }
  context.api=async()=>{context.selectedGrid=null;throw Object.assign(new Error('ocupada'),{status:423});};
  await assert.rejects(save(),/canceló/);
});
