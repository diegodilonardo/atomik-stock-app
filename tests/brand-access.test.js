const test=require('node:test');
const assert=require('node:assert/strict');
const {serializeBrands,visibleProducts}=require('../src/services/brand-access');
const {scopedGrid}=require('../src/services/grid-service');

test('solo el superadministrador asigna marcas a empresas habilitadas',()=>{
  const req={user:{},body:{companyIds:[1,2],brandsByCompany:{2:[' Montagne ','MONTAGNE']}}};
  assert.throws(()=>serializeBrands(req,1),{status:403});
  req.user.isSuperAdmin=true;
  assert.deepEqual(JSON.parse(serializeBrands(req,1)),{2:['MONTAGNE']});
  for(const map of [{3:['WAKE']},{2:[]},{1:[' ']}]){
    req.body.brandsByCompany=map;
    assert.throws(()=>serializeBrands(req,1),{status:400});
  }
});

test('moda y grillas respetan las marcas sin modificar los datos compartidos',()=>{
  const company={allowedBrands:['WAKE']};
  const products=[{DMARCA:'Wake'},{DMARCA:'Otra'},{}];
  assert.deepEqual(visibleProducts(products,company),[products[0]]);
  assert.equal(visibleProducts(products,{}).length,3);
  const grid={rules:{brand:['WAKE','Otra']},EMAIL_RECIPIENTS:'interno'};
  const scoped=scopedGrid(grid,company);
  assert.deepEqual(scoped.rules.brand,['WAKE']);
  assert.equal(scoped.EMAIL_RECIPIENTS,undefined);
  assert.equal(scopedGrid(grid,{allowedBrands:['ATOMIK']}),null);
  assert.equal(grid.rules.brand.length,2);
});
