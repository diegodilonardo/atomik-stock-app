const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { buildWorkbook } = require('../src/services/excel-service');

test('ACCIONADO se omite sin productos y resumen y pedido conservan referencias validas', async () => {
  const company = { ID_EMPRESA: 1, NOMBRE: 'Test', PUBLIC_PRICE_FACTOR: 1.85 };
  const row = { ID_EMPRESA: 1, NIVEL: 950, CODIGO: '001', COD_ALFA: '26001', DMODC: 'Modelo',
    DCOLORC: 'Azul', STOCK: 5, PARES: 12, PRECIO: 120, TALLC: '40', WEB_CLASSIFICATION: 'MODULOS' };
  for (const rows of [[], [row], [row, { ...row, NIVEL: 900, COD_ALFA: '26002' }]]) {
    const book = await buildWorkbook(company, rows, ['model', 'public', 'license']);
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(await book.xlsx.writeBuffer());
    assert.equal(loaded.getWorksheet('ACCIONADO'), undefined);
    const summary = loaded.getWorksheet('RESUMEN');
    assert.equal(summary.getRow(7).hidden, true);
    for (const col of ['D', 'E', 'F', 'G']) assert.equal(summary.getCell(`${col}7`).value, 0);
    assert.equal(summary.getCell('G9').formula, 'SUM(G6:G8)');
    for (const sheet of loaded.worksheets) sheet.eachRow(r => r.eachCell(cell => {
      if (cell.formula) assert.doesNotMatch(cell.formula, /ACCIONADO|#REF!/);
    }));
    if (rows.length) assert.match(loaded.getWorksheet('PEDIDO').getCell('A2').formula, /CONSOLIDADO/);
  }
  const confirmed={...row,COD_ALFA:'ACT',WEB_CLASSIFICATION:'ACCIONADO'};
  const mixed=await buildWorkbook(company,[{...row,POSSIBLE_ACTIONED:true},confirmed],['model','hideStockActioned']);
  const exported=await new ExcelJS.Workbook().xlsx.load(await mixed.xlsx.writeBuffer());
  assert.equal(exported.getWorksheet('MODULOS').getCell('L3').value,row.COD_ALFA);
  assert.equal(exported.getWorksheet('ACCIONADO').getCell('L3').value,'ACT');
  assert.equal(exported.getWorksheet('ACCIONADO').getCell('N3').value,null);
  assert.equal(exported.getWorksheet('MODULOS').getCell('N3').value,5);
  assert.match(exported.getWorksheet('RESUMEN').getCell('G7').formula,/ACCIONADO/);
  assert.match(exported.getWorksheet('CONSOLIDADO').getCell('C2').formula,/ACCIONADO/);
  const split=require('../public/js/stock-tabs').split;
  const manual=split([confirmed,{...confirmed,COD_ALFA:'NEW'}],[
    {name:'Accionado',type:'MODULOS',codes:[]},{name:'Ofertas',type:'MODULOS',codes:['ACT']}]);
  assert.deepEqual(manual.map(t=>[t.name,t.rows.map(r=>r.COD_ALFA)]),[['Accionado',['NEW']],['Ofertas',['ACT']]]);
  const populated = await buildWorkbook(company, [{ ...row, WEB_CLASSIFICATION: 'ACCIONADO' }],undefined,[{name:'ACCIONADO',type:'MODULOS',codes:[row.COD_ALFA]}]);
  assert.ok(populated.getWorksheet('ACCIONADO'));
  assert.equal(Boolean(populated.getWorksheet('RESUMEN').getRow(6).hidden), false);
  assert.match(populated.getWorksheet('RESUMEN').getCell('G6').formula, /ACCIONADO/);
});
