const test=require('node:test'),assert=require('node:assert/strict'),Excel=require('exceljs');
const {relations,readOrder,prepareProducts,buildOffer}=require('../src/services/meli-offer');
const product={COD_ALFA:'S1',NIVEL:900,COD_ANIO:'26',MODC:'100',DCOD_TEM:'IN',DCOLORC:'NEGRO',TALLC:'40',DMODC:'MODELO',DMARCA:'ATOMIK',EDAD:'ADULTO',SEXO:'MAS',RUBRO:'CALZADO',LICENCIAS:'SIN LICENCIA'};
const sources={relation:'M1|S1|2.0000000\nM1|S1|2.0000000\nM2|S1|1',master:'S1|001|7792800662771',prices:'26|XX|100|40 X 2|IN|ATOMIK|MODELO|N|1|0|100|CALZADO|SIN LICENCIA|NEGRO'};
test('desarma pedidos, deduplica relaciones idénticas y combina sueltos con costo inverso',()=>{
 const result=prepareProducts([{code:'M1',module:true,pairs:2,quantity:3},{code:'M2',module:true,pairs:1,quantity:2},{code:'S1',module:false,quantity:4}],sources,[product],{PUBLIC_PRICE_FACTOR:2},[]);
 assert.equal(result.rows.length,1);assert.equal(result.totalPairs,12);assert.equal(result.rows[0].cost,50);assert.equal(result.rows[0].cells['TAX-NCM'],'1111.11.11');assert.deepEqual(result.errors,[]);
});
test('no acepta desarmes incompletos, ambiguos ni cantidades inválidas',()=>{
 assert.equal(relations('M|S|1\nM|S|2').get('M').errors.length,1);
 assert.equal(relations('M|S|0').get('M').errors.length,1);
 const result=prepareProducts([{code:'M1',module:true,pairs:3,quantity:1}],sources,[product],{PUBLIC_PRICE_FACTOR:2},[]);assert.equal(result.errors.length,1);assert.equal(result.rows.length,0);
});
test('usa coeficiente específico de lista para sueltos y señala precios ambiguos',()=>{
 const rules=[{MARCA:'ATOMIK',NIVEL:900,LISTA:'04',FACTOR:4,ESPECIFICO:0}];
 const result=prepareProducts([{code:'S1',quantity:1}],sources,[product],{PUBLIC_PRICE_FACTOR:2},rules,'04');assert.equal(result.rows[0].cost,25);
 const conflict={...sources,prices:sources.prices+'\n'+sources.prices.replace('|100|CALZADO','|200|CALZADO')};
 const unresolved=prepareProducts([{code:'S1',quantity:1}],conflict,[product],{PUBLIC_PRICE_FACTOR:2},[]).rows[0];
 assert.ok(unresolved.issues.length);assert.equal(unresolved.cells['BUYING_TERMS-UNIT_PRICE'],null);assert.equal(unresolved.cells['BUYING_TERMS-SUGGESTED_RETAIL_PRICE'],null);
});
test('lee cantidades ingresadas, no stock ni totales, y conserva la plantilla sin columna cantidad',async()=>{
 const input=new Excel.Workbook(),s=input.addWorksheet('MODULOS');s.getRow(2).values=['CODIGO ALFA','PEDIDO','PARES','STOCK'];s.getRow(3).values=['M1',3,2,100];
 const orders=await readOrder(await input.xlsx.writeBuffer());assert.equal(orders[0].quantity,3);
 const preview=prepareProducts(orders,sources,[product],{PUBLIC_PRICE_FACTOR:2},[]);
 const book=new Excel.Workbook(),sheet=book.addWorksheet('Zapatillas');
 sheet.getRow(1).values=['MAIN-VENDOR_SKU','VARIATIONS-GTIN','BUYING_TERMS-UNIT_PRICE','TAX-NCM','MAIN-BRANCH_ID'];sheet.getCell('E8').value='Seleccionar';sheet.getCell('E9').value='Seleccionar';book.addWorksheet('extra info',{state:'hidden'}).getCell('A1').value='metadata';
 const output=new Excel.Workbook();await output.xlsx.load(await buildOffer(await book.xlsx.writeBuffer(),preview));
 assert.equal(output.getWorksheet('Zapatillas').getCell('E8').value,'Predeterminado');
 sheet.getCell('A8').value='SKU existente';
 await assert.rejects(buildOffer(await book.xlsx.writeBuffer(),preview),/ya contiene productos/);
 assert.equal(output.getWorksheet('Zapatillas').getCell('A8').value,'S1');assert.equal(output.getWorksheet('Zapatillas').getCell('C8').value,50);assert.equal(output.getWorksheet('Zapatillas').getCell('A9').value,null);assert.equal(output.getWorksheet('extra info').getCell('A1').value,'metadata');
});
test('elige el precio de la curva de origen y detecta conflictos entre módulos del mismo suelto',()=>{
 const catalog=[{...product,DCOLORC:'NEGR'},...['M1','M2'].map((code,i)=>({...product,COD_ALFA:code,NIVEL:950,TALLC:i?'XX':'YG'}))];
 const files={...sources,prices:sources.prices+'\n'+sources.prices.replace('|XX|','|YG|').replace('|100|CALZADO','|200|CALZADO')};
 const orders=[{code:'M1',module:true,pairs:2,quantity:1}];
 const run=()=>prepareProducts(orders,files,catalog,{PUBLIC_PRICE_FACTOR:2},[]).rows[0];
 assert.equal(run().publicPrice,200);
 assert.equal(run().cost,100);
 orders.push({code:'M2',module:true,pairs:1,quantity:1});
 assert.equal(run().publicPrice,null);
 assert.match(run().issues[0],/distintos/);
});
test('personaliza los datos MELI y arma una descripción distinta por variante',()=>{
 const {settings,offerFields}=require('../src/services/meli-settings');
 const config=settings({...settings(),'VARIATIONS-PACKAGE_WEIGHT':1.2,'TECH-DESCRIPTION':'{modelo} - {color}'});
 const first=offerFields(config,product);
 assert.equal(first['TECH-DESCRIPTION'],'MODELO - NEGRO');
 assert.equal(first['VARIATIONS-PACKAGE_WEIGHT'],1.2);
 assert.equal(offerFields(config,{...product,DCOLORC:'AZUL'})['TECH-DESCRIPTION'],'MODELO - AZUL');
 assert.throws(()=>settings({...config,'BUYING_TERMS-ORDER_MULTIPLE':0.5}),{status:400});
 assert.throws(()=>settings({...config,'TECH-DESCRIPTION':'{desconocido}'}),{status:400});
});
test('MELI asigna división, género y guía conservando los ceros del ID',()=>{
 const {settings,offerFields}=require('../src/services/meli-settings');
 const config=settings({...settings(),guides:{Hombre:'00123','Sin género infantil':'456'}});
 const adult=offerFields(config,product);
 assert.equal(adult['MAIN-BRANCH_ID'],'Predeterminado');
 assert.equal(adult['SIZE_CHART-SIZE_GRID_ID'],'00123');
 for(const EDAD of ['BABY','KIDS','JUNIOR','YOUTH','TEEN']){
  const child=offerFields(config,{SEXO:'UNI',EDAD});
  assert.equal(child['SIZE_CHART-GENDER'],'Sin género infantil');
  assert.equal(child['SIZE_CHART-SIZE_GRID_ID'],'456');
 }
 assert.equal(offerFields(config,{SEXO:'MAS',EDAD:''})['SIZE_CHART-SIZE_GRID_ID'],'');
 assert.equal(offerFields(config,{SEXO:'FEM',EDAD:'KIDS'})['SIZE_CHART-GENDER'],'Niñas');
});
