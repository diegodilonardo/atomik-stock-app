const test = require('node:test');
const assert = require('node:assert/strict');
const { localClock, validateSchedule } = require('../src/services/grid-scheduler');
const { refreshExportPath } = require('../src/services/grid-scheduler');
test('actualiza la ruta antigua antes de generar y conserva rutas completas personalizadas',async()=>{
 const grid={ID_GRID:9,ID_EMPRESA:3000,NAME:'Montagne L94',EXPORT_DIRECTORY:'C:\\Grillas',EXPORT_PATH:'C:\\Grillas\\Montagne L94 - 9.xlsx',EXPORT_STATUS:'SUCCESS'};
 const inputs={},queries=[];
 const pool={request:()=>({input(name,type,value){inputs[name]=value;return this;},async query(sql){queries.push(sql);}})};
 await refreshExportPath(pool,grid);
 assert.equal(grid.EXPORT_PATH,'C:\\Grillas\\Montagne L94.xlsx');
 assert.equal(grid.EXPORT_STATUS,null);
 assert.equal(inputs.path,grid.EXPORT_PATH);
 assert.equal(inputs.company,3000);
 await refreshExportPath(pool,grid);
 const custom={EXPORT_PATH:'C:\\Grillas\\manual - 9.xlsx'};
 await refreshExportPath(pool,custom);
 assert.equal(custom.EXPORT_PATH,'C:\\Grillas\\manual - 9.xlsx');
 assert.equal(queries.length,1);
});
test('horarios de exportacion en Argentina y validacion de destino', () => {
  assert.deepEqual(localClock(new Date('2026-09-22T02:30:00Z')), { date: '2026-09-21', time: '23:30' });
  assert.deepEqual(validateSchedule({ enabled: false }), { enabled: false, time: null, path: null });
  assert.equal(validateSchedule({ enabled: true, time: '07:00', path: 'C:\\Grillas\\diaria.xlsx' }).time, '07:00');
  for (const body of [{ enabled: 'true' }, { enabled: true, time: '24:00' }, { enabled: true, time: '08:00', path: 'relativa.xlsx' }, { enabled: true, time: '08:00', path: 'C:\\Grillas\\archivo.txt' }]) {
    assert.throws(() => validateSchedule(body), { status: 400 });
  }
});
test('permite carpetas compartidas y genera un archivo propio por grilla',()=>{
 const grid={NAME:'Montagne: Calzado',ID_GRID:12};
 const result=validateSchedule({enabled:true,time:'08:00',path:'\\\\servidor\\Grillas\\'},grid);
 assert.equal(result.directory,'\\\\servidor\\Grillas\\');
 assert.equal(result.path,'\\\\servidor\\Grillas\\Montagne- Calzado.xlsx');
 assert.equal(validateSchedule({enabled:true,time:'08:00',path:'C:\\'},grid).path,'C:\\Montagne- Calzado.xlsx');
 assert.equal(validateSchedule({enabled:true,time:'08:00',path:result.directory},{...grid,ID_GRID:13}).path,result.path);
 assert.equal(validateSchedule({enabled:true,time:'08:00',path:'C:\\Grillas\\anterior.xlsx'},grid).path,'C:\\Grillas\\anterior.xlsx');
 for(const path of ['relativa','C:relativa',''])assert.throws(()=>validateSchedule({enabled:true,time:'08:00',path},grid));
});
test('WAKE permite reprogramar para más tarde sin repetir al guardar la misma hora',()=>{
  const {rescheduleDate}=require('../src/services/grid-scheduler');
  const now=new Date('2026-12-17T16:16:54Z');
  const grid={EXPORT_TIME:'13:00'};
  const schedule={enabled:true,time:'13:17'};
  assert.equal(rescheduleDate(grid,schedule,now),'2026-12-17');
  assert.equal(rescheduleDate({EXPORT_TIME:'13:17'},schedule,now),null);
  assert.equal(rescheduleDate(grid,{...schedule,enabled:false},now),null);
  assert.equal(rescheduleDate(grid,schedule,new Date('2026-12-17T16:18:00Z')),null);
});
