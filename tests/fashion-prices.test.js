const test=require('node:test');
const assert=require('node:assert/strict');
const {applyFashionPrices}=require('../src/services/fashion-prices');
const {indexPrices,forMaster}=require('../src/services/fashion-prodbase');
test('sueltos de primera usan el precio por par de módulos relacionados sin reemplazar el directo',()=>{
  const {addModulePrices}=require('../src/services/fashion-prodbase');
  const line='27|1D|I00231|CURVA|VE|ATOMIK|ANORAK|N|0|0|109900|INDUMENTARIA|SIN LICENCIA|AZUL';
  const p={COD_ALFA:'S1',TALLC:'L',COD_ANIO:'27',MODC:'I00231',DCOD_TEM:'VE',DMARCA:'ATOMIK',RUBRO:'INDUMENTARIA',DCOLORC:'AZUL',NIVEL:900,DCLASIFIC:'PRIMERA',PARES:1};
  const parent={...p,COD_ALFA:'M1',TALLC:'1D',NIVEL:950,DCLASIFIC:'MOD.HOM',PARES:9};
  function price(extra='',changes={},rel='M1|S1|3.0000'){
    const single={...p,...changes};
    const index=addModulePrices(indexPrices(line+'\n'+extra),[parent,{...parent,COD_ALFA:'M2',TALLC:'2D'},single],rel);
    return applyFashionPrices([single],{PUBLIC_PRICE_FACTOR:2},[{MARCA:'ATOMIK',NIVEL:900,FACTOR:1.85}],index)[0];
  }
  assert.equal(price().PRICE_PUBLIC,109900);
  assert.equal(price().PRICE_WHOLESALE,59405.41);
  assert.equal(price('',{},'').PRICE_PUBLIC,0);
  assert.equal(price('',{DCOLORC:'BEIGE'}).PRICE_PUBLIC,0);
  assert.equal(price('',{DCLASIFIC:'SEGUNDA'}).PRICE_PUBLIC,0);
  const direct=line.replace('1D','L');
  assert.equal(price(direct.replace('109900','89000')).PRICE_PUBLIC,89000);
  assert.equal(price(direct.replace('109900','0')).PRICE_PUBLIC,0);
  assert.equal(price(line.replace('1D','2D').replace('109900','99000'),{},'M1|S1|3\nM2|S1|1').PRICE_PUBLIC,0);
});
test('PRODBASE de Moda toma el campo 11 por par y no hereda el DBI ante errores',async()=>{
  const row='27|S|CAT027|S|AN|ATOMIK|REMERA|N|123|0|89900.0000|INDUMENTARIA|TALLERES|BLANCO-MARINO';
  const product={COD_ANIO:'27',TALLC:'S',MODC:'CAT027',DCOD_TEM:'AN',DMARCA:'Atomik',
    RUBRO:'INDUMENTARIA',LICENCIAS:'TALLERES',DCOLORC:'BLANCO-MARINO',PRECIO:123,PARES:1,NIVEL:900};
  const company={CODIGO:'0',PUBLIC_PRICE_FACTOR:1.85};
  const price=(fields={},data=row)=>applyFashionPrices([{...product,...fields}],company,
    [{MARCA:'ATOMIK',NIVEL:950,FACTOR:2}],indexPrices(data))[0];
  assert.equal(price().PRICE_PUBLIC,89900);
  assert.equal(price().PRICE_WHOLESALE,48594.59);
  assert.equal(price({NIVEL:950,PARES:12}).PRICE_WHOLESALE,44950);
  assert.equal(price({},row+'\n'+row).PRICE_PUBLIC,89900);
  for(const p of [price({TALLC:'M'}),price({DCLASIFIC:'SEGUNDA'}),price({DCOLORC:'NEGRO'}),
    price({},row+'\n'+row.replace('89900','79900')),price({},row.replace('89900','0'))]){
    assert.equal(p.PRICE_PUBLIC,0);
    assert.equal(p.PRICE_WHOLESALE,0);
    assert.ok(p.PRICE_ISSUE);
  }
  assert.equal(await forMaster({}, {CODIGO:'70000'}),null);
});
test('precios de moda usan combinación, marca y empresa; respetan nivel, lista y ceros',()=>{
  const product={DMARCA:'ATOMIK',LICENCIAS:'SAN LORENZO',RUBRO:'INDUMENTARIA',NIVEL:950,PARES:1,PRECIO:100};
  const company={PUBLIC_PRICE_FACTOR:1.85};
  const brand={MARCA:'ATOMIK',NIVEL:950,ESPECIFICO:false,LISTA:'',FACTOR:1.87};
  const exact={...brand,ESPECIFICO:true,LICENCIA:'SAN LORENZO',RUBRO:'INDUMENTARIA',FACTOR:1.9};
  const price=(p,rules)=>applyFashionPrices([p],company,rules)[0].PRICE_PUBLIC;
  assert.equal(price(product,[]),185);
  assert.equal(price(product,[brand]),187);
  assert.equal(price(product,[brand,exact]),190);
  assert.equal(price({...product,PRECIO:0},[exact]),0);
  assert.equal(price({...product,NIVEL:900},[exact]),185);
  assert.equal(price({...product,LICENCIAS:''},[brand,exact]),187);
  assert.equal(price({...product,LICENCIAS:'SIN LICENCIA'},[{...exact,LICENCIA:'',FACTOR:2}]),200);
  assert.equal(price(product,[{...exact,LISTA:'03',FACTOR:2}]),185);
  assert.equal(price({...product,LISTA:'03'},[exact,{...brand,LISTA:'03',FACTOR:2}]),200);
  assert.equal(price({...product,LISTA:'03'},[brand,{...exact,LISTA:'03',FACTOR:2.1}]),210);
  assert.equal(product.PRICE_PUBLIC,undefined,'no modifica la copia compartida del maestro');
});

test('precios por par y subtotal por módulos conservan el importe del maestro',()=>{
  const p=applyFashionPrices([{PARES:12,PRECIO:1200}],{PUBLIC_PRICE_FACTOR:1.85},[])[0];
  assert.equal(p.PRICE_WHOLESALE,100);assert.equal(p.PRICE_PUBLIC,185);
  assert.equal(p.PRICE_WHOLESALE*p.PARES*3,3600);
  assert.equal(p.PRECIO,1200);
  for(const pairs of [0,-1,null,undefined]) assert.throws(()=>applyFashionPrices([{PARES:pairs,PRECIO:100}],{PUBLIC_PRICE_FACTOR:1.85},[]),/pares por módulo/);
});
test('precio público se redondea al entero más cercano después del coeficiente',()=>{
 const {applyFashionPrices}=require('../src/services/fashion-prices');
 const rows=applyFashionPrices([10.24,10.25,0].map(PRECIO=>({PRECIO,PARES:1})),{PUBLIC_PRICE_FACTOR:2},[]);
 assert.deepEqual(rows.map(p=>p.PRICE_PUBLIC),[20,21,0]);
 assert.equal(rows[0].PRICE_WHOLESALE,10.24);
});
