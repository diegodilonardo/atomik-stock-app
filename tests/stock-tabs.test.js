const test=require('node:test');
const assert=require('node:assert/strict');
const ExcelJS=require('exceljs');
const {normalizeRules}=require('../src/services/stock-rules');
const {buildWorkbook}=require('../src/services/excel-service');
const tabs=[
  {name:"Kids' azul",type:'SUELTOS',codes:['A']},
  {name:'Invierno',type:'MODULOS',codes:['B','C']},
  {name:'Vacía',type:'ACCIONADO',codes:[]}
];
test('valida solapas y no permite duplicar códigos ni nombres reservados',()=>{
  assert.deepEqual(normalizeRules({stockTabs:tabs},true).stockTabs,[tabs[0],tabs[1],{...tabs[2],type:'MODULOS'}]);
  for(const item of [{name:'Pedido'},{name:'consolidado'},{name:'Invierno'},{type:'OTRO'},{codes:['B']}]){
    assert.throws(()=>normalizeRules({stockTabs:[...tabs,{name:'Otra',type:'MODULOS',codes:[],...item}]},true));
  }
});
for(const list of [false,true])test('solapas de stock con sueltos '+(list?'en lista':'agrupados'),async()=>{
  const rows=['A','B','C','D','E'].map((code,i)=>({
    ID_EMPRESA:1,COD_ALFA:code,CODIGO:'0'+i,DMODC:'Calzado',DCOLORC:'Azul',
    NIVEL:i===0||i===4?900:950,WEB_CLASSIFICATION:i===2?'ACCIONADO':'MODULOS',
    ACTIONED_SINGLE:i===0,STOCK:5,TALLC:'38',PARES:1,PRECIO:100
  }));
  const book=await buildWorkbook({ID_EMPRESA:1,NOMBRE:'Test',PUBLIC_PRICE_FACTOR:2},
    rows,['model','brand','hideStockModules',...(list?['singlesList']:[])],tabs);
  const loaded=await new ExcelJS.Workbook().xlsx.load(await book.xlsx.writeBuffer());
  assert.deepEqual(loaded.worksheets.map(s=>s.name),["Kids' azul",'Invierno','MODULOS','SUELTOS','RESUMEN','PEDIDO','CONSOLIDADO']);
  const summary=loaded.getWorksheet('RESUMEN'),c=loaded.getWorksheet('CONSOLIDADO');
  assert.equal(summary.getCell('G10').formula,'SUM(G6:G9)');
  assert.match(summary.getCell('G7').formula,/Invierno/);
  assert.equal(c.rowCount,5);
  assert.equal(loaded.getWorksheet("Kids' azul").getCell('D3').fill.fgColor.argb,'FFFFF0CD');
  assert.notEqual(loaded.getWorksheet('SUELTOS').getCell('D3').fill.fgColor?.argb,'FFFFF0CD');
  assert.match(c.getCell('C1').formula,/'Kids'' azul'!/);
  assert.match(c.getCell('C3').formula,/Invierno/);
  assert.equal(loaded.getWorksheet('Invierno').getCell('N3').value,null);
  assert.equal(loaded.getWorksheet('Invierno').getCell('N4').value,5);
  assert.equal(loaded.getWorksheet('Invierno').getCell('M3').protection.locked,false);
});

test('PDF y Excel ordenan por precio descendente y modelo numérico dentro de la solapa',async()=>{
  const {reportLines}=require('../src/services/stock-pdf');
  const {stockOrder}=normalizeRules({stockOrder:'-public,model,color'},true);
  for(const value of ['model,-model','unknown','model,brand,color,year',{}]){
    assert.throws(()=>normalizeRules({stockOrder:value},true),{status:400});
  }
  const rows=['Z10','A','Z2'].map((DMODC,i)=>({
    ID_EMPRESA:1,COD_ALFA:DMODC,CODIGO:String(i),DMODC,DCOLORC:'Azul',NIVEL:950,
    STOCK:5,TALLC:'38',PARES:1,PRECIO:100,PRICE_PUBLIC:i===1?99:200
  }));
  const expected=['Z2','Z10','A'];
  assert.deepEqual(reportLines(rows,'none',stockOrder).get('').map(item=>item.r.DMODC),expected);
  const book=await buildWorkbook({ID_EMPRESA:1,NOMBRE:'Test',PUBLIC_PRICE_FACTOR:2},
    rows,['model'],[{name:'Ofertas',type:'MODULOS',codes:expected}],stockOrder);
  assert.deepEqual([3,4,5].map(i=>book.getWorksheet('Ofertas').getCell('D'+i).value),expected);
});
