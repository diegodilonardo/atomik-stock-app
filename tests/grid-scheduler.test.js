const test = require('node:test');
const assert = require('node:assert/strict');
const { localClock, validateSchedule } = require('../src/services/grid-scheduler');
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
 assert.equal(result.path,'\\\\servidor\\Grillas\\Montagne- Calzado - 12.xlsx');
 assert.equal(validateSchedule({enabled:true,time:'08:00',path:'C:\\'},grid).path,'C:\\Montagne- Calzado - 12.xlsx');
 assert.notEqual(validateSchedule({enabled:true,time:'08:00',path:result.directory},{...grid,ID_GRID:13}).path,result.path);
 assert.equal(validateSchedule({enabled:true,time:'08:00',path:'C:\\Grillas\\anterior.xlsx'},grid).path,'C:\\Grillas\\anterior.xlsx');
 for(const path of ['relativa','C:relativa',''])assert.throws(()=>validateSchedule({enabled:true,time:'08:00',path},grid));
});
