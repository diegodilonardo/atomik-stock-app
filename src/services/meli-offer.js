const Excel = require('exceljs');
const {Client} = require('basic-ftp');
const {Writable} = require('node:stream');
const {applyFashionPrices} = require('./fashion-prices');
const norm = v => String(v ?? '').trim().toUpperCase();
const invalid = message => Object.assign(new Error(message), {status:400});
const paths = {
  relation:'/productos/maestros_vicbor/TBL_RELACION.TXT',
  master:'/PRODUCTOS/MAESTROS_VICBOR/TBL_MAESTRO_PRODS_ATOMIK.TXT',
  prices:'/PRECIOS/VICBOR/TBL_PRODBASE_VICBOR.TXT'
};
async function readSources(company) {
  const source = require('./fashion-source').fashionSource({...company,FASHION_FTP_PATH:paths.master});
  const client = new Client(30000), result = {};
  try {
    await client.access({host:source.host,port:source.port,user:source.user,password:source.password,secure:source.secure});
    for (const [key,path] of Object.entries(paths)) {
      const chunks=[];let bytes=0;
      await client.downloadTo(new Writable({write(chunk,encoding,done){
        bytes+=chunk.length;
        if(bytes>80*1024*1024)return done(invalid('El archivo FTP supera 80 MB.'));
        chunks.push(chunk);done();
      }}),path);
      result[key]=new TextDecoder('windows-1252').decode(Buffer.concat(chunks));
      if(!result[key].trim())throw invalid(`El archivo ${path} está vacío.`);
    }
    return result;
  } catch(error) {
    if(error.status)throw error;
    throw invalid('No se pudieron leer las fuentes de Mercado Libre del FTP. Revisá conexión y archivos.');
  } finally {client.close();}
}
const lines = text => text.split(/\r?\n/).filter(x=>x.trim()).map(x=>x.split('|').map(v=>v.trim()));
function relations(text) {
  const map=new Map();
  for(const row of lines(text)){
    const [parent,child,value]=row, key=norm(parent);
    if(!key)continue;
    if(!map.has(key))map.set(key,{items:new Map(),errors:[]});
    const entry=map.get(key),quantity=Number(value);
    if(row.length!==3||!child||!value||!Number.isSafeInteger(quantity)||quantity<=0){entry.errors.push('Cantidad de relación inválida');continue;}
    if(entry.items.has(norm(child))&&entry.items.get(norm(child))!==quantity)entry.errors.push('Relación repetida con cantidades distintas');
    entry.items.set(norm(child),quantity);
  }
  return map;
}
async function readOrder(buffer) {
  const book=new Excel.Workbook();
  try{await book.xlsx.load(buffer);}catch{throw invalid('No se pudo leer el pedido XLSX.');}
  const orders=[];
  for(const name of ['MODULOS','ACCIONADO','SUELTOS']){
    const sheet=book.getWorksheet(name);if(!sheet)continue;
    const headers=new Map();sheet.getRow(2).eachCell(cell=>headers.set(norm(cell.text),cell.col));
    const code=headers.get('CODIGO ALFA')||headers.get('COD_ALFA'),qty=headers.get('PEDIDO');
    if(!code||!qty)throw invalid(`La solapa ${name} debe tener CODIGO ALFA y PEDIDO en columnas (formato en lista).`);
    for(let r=3;r<=sheet.rowCount;r++){
      const row=sheet.getRow(r),alfa=norm(row.getCell(code).value);if(!alfa)continue;
      const value=row.getCell(qty).value;
      if(value===null||value===''||value===0)continue;
      if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)throw invalid(`Pedido inválido en ${name}, fila ${r}. Usá cantidades enteras.`);
      orders.push({code:alfa,quantity:value,module:name!=='SUELTOS',pairs:Number(row.getCell(headers.get('PARES')||21).value)});
    }
  }
  if(!orders.length)throw invalid('No hay productos con PEDIDO mayor a cero en el archivo.');
  return orders;
}
const {settings,offerFields}=require('./meli-settings');
function prepareProducts(orders,sources,products,company,factors,list='',config=settings()) {
  const relation=relations(sources.relation),masters=new Map(),catalog=new Map(products.map(p=>[norm(p.COD_ALFA),p]));
  const errors=[],selected=new Map();
  for(const r of lines(sources.master)){
    const key=norm(r[0]);if(!masters.has(key))masters.set(key,new Set());
    masters.get(key).add(r[2]||'');
  }
  const prices=new Map();
  for(const r of lines(sources.prices)){
    if(r.length!==14)continue;
    const key=[r[0],r[2],r[4],r[13]].map(norm).join('|');
    if(!prices.has(key))prices.set(key,[]);prices.get(key).push(r);
  }
  const origins=new Map();
  function add(code,qty,parent=null){
    if(!origins.has(code))origins.set(code,new Set());
    origins.get(code).add(parent);
    const total=(selected.get(code)||0)+qty;
    if(!Number.isSafeInteger(total)||total<=0)throw invalid(`Cantidad fuera de rango para ${code}.`);
    selected.set(code,total);
  }
  for(const order of orders){
    if(!order.module){add(order.code,order.quantity);continue;}
    const rel=relation.get(order.code);
    if(!rel||rel.errors.length||!rel.items.size){errors.push(`${order.code}: ${rel?.errors.join(', ')||'sin relación de sueltos'}`);continue;}
    const pairs=[...rel.items.values()].reduce((a,b)=>a+b,0);
    if(order.pairs>0&&pairs!==order.pairs){errors.push(`${order.code}: la relación suma ${pairs} pares y el pedido indica ${order.pairs}.`);continue;}
    for(const [code,qty] of rel.items)add(code,qty*order.quantity,order.code);
  }
  const rows=[];
  for(const [code,quantity] of selected){
    const p=catalog.get(code),issues=[];
    if(!p||Number(p.NIVEL)!==900){errors.push(`${code}: no se encontró un suelto en el maestro de moda.`);continue;}
    const eans=masters.get(code),ean=eans?.size===1?[...eans][0]:'';
    if(!ean||!/^\d{8}$|^\d{12,14}$/.test(ean))issues.push('EAN ausente, ambiguo o inválido');
    const values=new Set();
    for(const origin of origins.get(code)){
      const parent=catalog.get(origin);
      const source=parent||p;
      const candidates=prices.get([source.COD_ANIO,source.MODC,source.DCOD_TEM,source.DCOLORC].map(norm).join('|'))||[];
      const matches=parent && norm(parent.TALLC)
        ? candidates.filter(r=>norm(r[1])===norm(parent.TALLC))
        : candidates;
      if(!matches.length)values.add(NaN);
      for(const r of matches)values.add(r[10].trim()?Number(r[10]):NaN);
    }
    const candidatePrice=values.size===1?[...values][0]:null;
    const publicPrice=Number.isFinite(candidatePrice)&&candidatePrice>0?candidatePrice:null;
    if(publicPrice===null)issues.push(values.has(NaN)?'Falta precio público para la combinación solicitada':values.size>1?'Precios públicos distintos para el mismo SKU':'Precio público cero o inválido');
    let cost=null;
    if(publicPrice>0){
      const priced=applyFashionPrices([{...p,PRECIO:publicPrice,PARES:1,NIVEL:900,LISTA:list}],company,factors)[0];
      cost=Math.round(publicPrice/priced.PUBLIC_PRICE_FACTOR*100)/100;
    }
    const configured=offerFields(config,p);
    const gender=configured['SIZE_CHART-GENDER'],guide=configured['SIZE_CHART-SIZE_GRID_ID'];
    if(!gender)issues.push('Revisar sexo o edad en el maestro');
    else if(!guide)issues.push('Falta guía de talles para '+gender);
    const title=`${p.DGRUPO||'Calzado'} ${p.DMARCA||'ATOMIK'} ${p.DMODC}`;
    if(title.length>60)issues.push('Título supera 60 caracteres');
    rows.push({code,quantity,model:p.DMODC,color:p.DCOLORC,size:p.TALLC,gender,guide,ean,cost,publicPrice,issues,
      cells:{...configured,'MAIN-TITLE':title,'MAIN-VENDOR_SKU':code,'SIZE_CHART-BRAND':p.DMARCA||'ATOMIK','VARIATIONS-GTIN':issues.some(x=>x.startsWith('EAN'))?'':ean,
        'TAX-NCM':'1111.11.11','BUYING_TERMS-UNIT_PRICE':cost,'BUYING_TERMS-SUGGESTED_RETAIL_PRICE':publicPrice,
        'SIZE_CHART-MODEL':p.DMODC,'SIZE_CHART-GENDER':gender,'SIZE_CHART-SIZE':String(p.TALLC),'VARIATIONS-COLOR':p.DCOLORC}});
  }
  rows.sort((a,b)=>a.model.localeCompare(b.model,'es')||a.color.localeCompare(b.color,'es')||a.size.localeCompare(b.size,'es',{numeric:true}));
  return {rows,errors,totalPairs:[...selected.values()].reduce((a,b)=>a+b,0)};
}
async function buildOffer(template,preview){
  const book=new Excel.Workbook();try{await book.xlsx.load(template);}catch{throw invalid('No se pudo leer la plantilla XLSX.');}
  const sheet=book.getWorksheet('Zapatillas');
  if(!sheet)throw invalid('La plantilla debe contener la solapa Zapatillas.');
  const columns=new Map();sheet.getRow(1).eachCell(c=>columns.set(c.text,c.col));
  for(const key of ['MAIN-VENDOR_SKU','VARIATIONS-GTIN','BUYING_TERMS-UNIT_PRICE','TAX-NCM'])if(!columns.has(key))throw invalid(`Falta la columna ${key} en la plantilla.`);
  if(preview.rows.length>sheet.rowCount-7)throw invalid('La cantidad de productos supera las filas disponibles de la plantilla.');
  // Preserve the template's dropdown prompts and other unmapped fields.
  for(let r=8;r<=sheet.rowCount;r++){
    if(sheet.getCell(r,columns.get('MAIN-VENDOR_SKU')).value)
      throw invalid('La plantilla ya contiene productos. Elegí una plantilla vacía para evitar mezclar ofertas.');
  }
  preview.rows.forEach((row,i)=>{for(const [key,value] of Object.entries(row.cells)){
    const col=columns.get(key);if(!col)continue;
    const cell=sheet.getCell(i+8,col);cell.value=value;
    if(['MAIN-VENDOR_SKU','VARIATIONS-GTIN','TAX-NCM','SIZE_CHART-SIZE','SIZE_CHART-SIZE_GRID_ID'].includes(key))cell.numFmt='@';
    if(['BUYING_TERMS-UNIT_PRICE','BUYING_TERMS-SUGGESTED_RETAIL_PRICE'].includes(key))cell.numFmt='0.00';
  }});
  return Buffer.from(await book.xlsx.writeBuffer());
}
module.exports={readSources,relations,readOrder,prepareProducts,buildOffer};
