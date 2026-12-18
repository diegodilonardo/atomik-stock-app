const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync('public/js/app.js','utf8');

test('actualiza la selección sin casillas y con una o varias filas',()=>{
  const controls = {};
  const boxes = [];
  const selectedProducts = new Set();
  const selectionTypes = new Map();
  const update = vm.runInNewContext(source.slice(source.indexOf('function updateSelection()'),
    source.indexOf('async function loadStock()'))+'\nupdateSelection', {
    $: selector => controls[selector] ??= {},
    $$: selector => { assert.equal(selector,'.row-check'); return boxes; },
    selectedProducts, selectionTypes, canExclude:()=>true
  });
  update();
  assert.equal(controls['#selectAll'].checked,false);
  boxes.push({dataset:{kind:'SUELTOS',codes:'["S","M"]'}});
  selectedProducts.add('S');
  update();
  assert.equal(controls['#selectAll'].indeterminate,true);
  selectedProducts.add('M');
  update();
  assert.equal(controls['#selectAll'].checked,true);
  assert.equal(controls['#excludeSelected'].disabled,false);
  assert.equal(controls['#markActioned'].disabled,true);
  assert.equal(controls['#removeActioned'].disabled,true);
  boxes.pop();
  selectedProducts.clear();
  boxes.push({value:'A',dataset:{kind:'MODULOS'}});
  selectedProducts.add('A');
  update();
  assert.equal(controls['#selectAll'].checked,true);
  assert.equal(selectionTypes.get('A'),'MODULOS');
  boxes.push({value:'B',dataset:{kind:'ACCIONADO'}});
  update();
  assert.equal(controls['#selectAll'].indeterminate,true);
  assert.equal(controls['#markActioned'].disabled,false);
  assert.equal(controls['#removeActioned'].disabled,true);
  selectedProducts.add('B');
  update();
  assert.equal(controls['#removeActioned'].disabled,false);
  assert.equal(controls['#markActioned'].disabled,false);
  selectedProducts.delete('A');
  update();
  assert.equal(controls['#markActioned'].disabled,true);
  assert.equal(controls['#removeActioned'].disabled,false);
});

test('asigna accionados a una solapa nueva o existente sin cambiar su clasificación',()=>{
  let move;
  const context=vm.createContext({
    $:()=>({addEventListener:(event,fn)=>{move=fn;}}),
    StockTabs:require('../public/js/stock-tabs'),stockTabs:[],
    selectedProducts:new Set(['A','B']),selectionTypes:new Map([['A','ACCIONADO'],['B','ACCIONADO']]),
    canExclude:()=>true,prompt:(_,name)=>name,toast(){},updateSelection(){},refreshTabControls(){}
  });
  vm.runInContext(source.slice(source.indexOf('function assignTab('),source.indexOf("$('#addStockTab').addEventListener")),context);
  move({target:{value:'new'}});
  assert.equal(context.stockTabs[0].name,'ACCIONADO');
  assert.equal(context.stockTabs[0].type,'MODULOS');
  assert.equal(context.stockTabs[0].codes.join(','),'A,B');
  context.selectedProducts.add('A');
  move({target:{value:'-1'}});
  assert.equal(context.stockTabs[0].codes.join(','),'B');
  context.selectedProducts.add('A');
  move({target:{value:'0'}});
  assert.equal(context.stockTabs[0].codes.join(','),'B,A');
  assert.equal(context.selectionTypes.get('A'),'ACCIONADO');
});
