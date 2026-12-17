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
