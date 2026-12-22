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
  for(const name of ['Invierno','MODULOS',...(list?["Kids' azul",'SUELTOS']:[])]){
    const sheet=loaded.getWorksheet(name);
    assert.equal(sheet.sheetProtection.autoFilter,true);
    assert.equal(sheet.getTables().length,1);
    assert.ok(sheet.getTables()[0].table.columns.every(column=>column.filterButton));
  }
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

test('orden manual guardado por marca y modelo en PDF y Excel',async()=>{
  const {modelList,stockOrder}=require('../src/services/stock-order');
  const {reportLines}=require('../src/services/stock-pdf');
  const rows=['A','Z','Z','Z','B'].map((DMODC,i)=>({
    ID_EMPRESA:1,COD_ALFA:'sku'+i,CODIGO:String(i),DMODC,DCOLORC:i===1?'Rojo':'Azul',
    MARCA:i===3?'Otra':'Marca',NIVEL:950,STOCK:2,TALLC:'38',PARES:1,PRECIO:100
  }));
  const models=modelList(rows.slice(0,4),'model');
  assert.equal(models.length,3);
  const manual={enabled:true,criteria:'color',models:[models[1].id,models[0].id,models[2].id]};
  const rules=normalizeRules(JSON.parse(JSON.stringify({stockOrder:manual})),true);
  const expected=['sku2','sku1','sku0','sku3','sku4'];
  assert.deepEqual(reportLines(rows,'none',rules.stockOrder).get('').map(i=>i.r.COD_ALFA),expected);
  const book=await buildWorkbook({ID_EMPRESA:1,NOMBRE:'Test',PUBLIC_PRICE_FACTOR:2},
    rows,['model'],[],rules.stockOrder);
  assert.deepEqual(expected.map((_,i)=>book.getWorksheet('MODULOS').getCell('L'+(i+3)).value),expected);
  assert.equal([...rows].sort(stockOrder({...manual,enabled:false}))[0].DMODC,'A');
  assert.throws(()=>normalizeRules({stockOrder:{...manual,models:[models[0].id,models[0].id]}},true),{status:400});
});
