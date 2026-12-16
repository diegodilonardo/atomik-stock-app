const test = require('node:test');
const assert = require('node:assert/strict');
const { FIELDS, parseStockText, splitStockPrices } = require('../src/services/stock-parser');

function validLine(overrides = {}) {
  const row = Object.fromEntries(FIELDS.map((field) => [field, '0']));
  Object.assign(row, {
    rubro: 'CALZADO', cod_alfa: '2721135052001R9', codigo: '888889000067828',
    dmodc: 'BARESTEP', det_linea: 'LIFESTYLE', dcolorc: 'BLANCO', pares: '15',
    dtallc: '21 AL 26 X 15 PARES', sexo: 'UNI', edad: 'BABY', precio: '445135.1400',
    nombre: '21 AL 26', stock: '212.0000000', deposito: '7', nivel: '950',
    tallc: 'R9', disciplina: 'URBANO', dtoesp: '0.000', p_bas: '445135.1400', estadio: '',
    ...overrides
  });
  return FIELDS.map((field) => row[field]).join('|');
}

test('la estructura tiene 79 campos y respeta el orden de fotos', () => {
  assert.equal(FIELDS.length, 79);
  assert.deepEqual(FIELDS.slice(71), ['colorc', 'cod_tem', 'cod_anio', 'modc', 'dtoesp', 'p_bas', 'estadio', 'licencia']);
});
test('conserva ceros iniciales y acepta archivos anteriores de 74 campos', () => {
  const row = parseStockText(validLine({ colorc: '01', cod_tem: '2', cod_anio: '26', modc: '00345' }))[0];
  assert.equal(row.colorc, '01'); assert.equal(row.modc, '00345');
  const legacy = validLine().split('|').filter((_, index) => ![71,72,73,74,78].includes(index)).join('|');
  assert.equal(parseStockText(legacy)[0].modc, null);
  assert.equal(parseStockText(legacy)[0].p_bas, 445135.14);
});
test('rechaza formatos parciales y mezclados', () => {
  const line = validLine();
  assert.throws(() => parseStockText(line.split('|').slice(0, 77).join('|')), /74, 78 o 79/);
  assert.throws(() => parseStockText(line + '\n' + line.split('|').slice(0, 74).join('|')), /mezcla/);
});

test('convierte correctamente un registro valido', () => {
  const rows = parseStockText(`${validLine()}\r\n`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].deposito, 7);
  assert.equal(rows[0].stock, 212);
  assert.equal(rows[0].cod_alfa, '2721135052001R9');
});

test('rechaza una fila con columnas faltantes', () => {
  assert.throws(() => parseStockText('CALZADO|CODIGO'), /se esperaban 74, 78 o 79 campos/);
});

test('rechaza claves duplicadas', () => {
  const line = validLine();
  assert.throws(() => parseStockText(`${line}\n${line}`), /Clave duplicada/);
});

test('rechaza depositos no admitidos', () => {
  assert.throws(() => parseStockText(validLine({ deposito: '9' })), /deposito inesperado/);
});

function extendedLine(overrides = {}) {
  const values = validLine(overrides).split('|');
  return [...values.slice(0, 75), values[78], ...values.slice(75, 78)].join('|');
}

test('MIDING acepta 82 campos, deposito 21 y conserva codigos adicionales', () => {
  const row = parseStockText(extendedLine({ deposito: '21', licencia: 'SAN LORENZO', dtoesp: '12.5', estadio: 'ACTIVO' }) + '|47 STREET|093|017')[0];
  assert.equal(row.licencia, 'SAN LORENZO');
  assert.equal(row.dtoesp, 12.5);
  assert.equal(row.estadio, 'ACTIVO');
  assert.equal(row.deposito, 21);
  assert.equal(row.marca, '47 STREET');
  assert.equal(row.lista, '093');
  assert.equal(row.version, '017');
  assert.equal(row.p_bas, 445135.14);
  const atomik = parseStockText(validLine())[0];
  assert.equal(atomik.marca, null);
  assert.equal(atomik.lista, null);
  assert.equal(atomik.version, null);
  assert.throws(() => parseStockText(extendedLine() + '|MARCA|' + '1'.repeat(31) + '|17'), /lista supera/);
});

test('separa listas sin sumar stock y rechaza inconsistencias o duplicados en la misma lista', () => {
  const first = extendedLine({ deposito: '21', stock: '10', precio: '100' }) + '|MARCA|93|17';
  const second = extendedLine({ deposito: '21', stock: '10', precio: '90' }) + '|MARCA|94|12';
  const result = splitStockPrices(parseStockText(first + '\n' + second));
  assert.equal(result.stock.length, 1);
  assert.equal(result.stock[0].stock, 10);
  assert.deepEqual(result.prices.map(row => row.precio), [100, 90]);
  assert.throws(() => parseStockText(first + '\n' + first), /duplicada/);
  const conflict = extendedLine({ deposito: '21', stock: '11' }) + '|MARCA|94|12';
  assert.throws(() => splitStockPrices(parseStockText(first + '\n' + conflict)), /stock/);
  assert.throws(() => splitStockPrices(parseStockText(extendedLine() + '|MARCA|93|')), /incompletas/);
});
test('GYD admite 72 campos del depósito 16 solo para la empresa 70000', () => {
  const line = validLine({ deposito: '16' }).split('|').slice(0,71).concat('0.000').join('|');
  const [row] = parseStockText(line, '70000');
  assert.equal(row.stock, 212);
  assert.equal(row.deposito, 16);
  assert.equal(row.p_bas, 0);
  assert.equal(row.estadio, null);
  assert.throws(() => parseStockText(line, '0'), /72/);
  assert.throws(() => parseStockText(line.replace('|16|950|','|7|950|'), '70000'), /deposito/);
});
function wakeLine(overrides = {}) {
  const values = extendedLine({colorc:'15', cod_anio:'26', modc:'150197', ...overrides}).split('|');
  values.splice(72,1);
  for (let i=47; i<=61; i+=2) values.splice(i,0,'0');
  return [...values,'WAKE','03','2'].join('|');
}

test('GYD WAKE de 89 campos conserva talles, datos de foto y lista', () => {
  const line = wakeLine({t38:'1',t39:'2',t40:'3',t45:'4',t46:'5'});
  const [row] = parseStockText(line, '70000');
  assert.deepEqual([row.t38,row.t39,row.t40,row.t45,row.t46],[1,2,3,4,5]);
  assert.deepEqual([row.stock,row.deposito,row.nivel,row.tallc],[212,7,950,'R9']);
  assert.deepEqual([row.colorc,row.cod_tem,row.cod_anio,row.modc],['15',null,'26','150197']);
  assert.deepEqual([row.marca,row.lista,row.version],['WAKE','03','2']);
  assert.throws(()=>parseStockText(line,'0'),/89/);
  const extra=line.split('|');
  extra[47]='1';
  assert.throws(()=>parseStockText(extra.join('|'),'70000'),/columna adicional/);
});
test('WAKE de 90 campos conserva temporada, año y lista', () => {
  const values = wakeLine().split('|');
  values.splice(80,0,'1');
  const [row] = parseStockText(values.join('|'),'70000');
  assert.deepEqual([row.colorc,row.cod_tem,row.cod_anio,row.modc,row.marca,row.lista,row.version],
    ['15','1','26','150197','WAKE','03','2']);
});
test('WAKE admite grupo y subgrupo después de versión',()=>{
  const [row]=parseStockText(wakeLine()+'|ZAPATILLAS|URBANAS','70000');
  assert.deepEqual([row.version,row.dgrupo,row.dsubgrupo],['2','ZAPATILLAS','URBANAS']);
});
