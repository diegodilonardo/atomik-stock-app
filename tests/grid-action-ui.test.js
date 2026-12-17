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
