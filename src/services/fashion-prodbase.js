const {Client}=require('basic-ftp');
const {Writable}=require('node:stream');
const {fashionSource}=require('./fashion-source');
const path='/PRECIOS/VICBOR/TBL_PRODBASE_VICBOR.TXT';
const norm=v=>String(v??'').trim().toUpperCase();
const key=fields=>JSON.stringify(fields.map(norm));
const license=v=>norm(v)==='SIN LICENCIA'?'':norm(v);

function indexPrices(text){
  const index=new Map();
  for(const line of text.split(/\r?\n/)){
    if(!line.trim())continue;
    const r=line.split('|');
    if(r.length!==14)continue;
    const id=key([r[0],r[1],r[2],r[4],r[5],r[11],license(r[12]),r[13]]);
    const value=Number(r[10]);
    const price=Number.isFinite(value)&&value>0?value:0;
    index.set(id,index.has(id)&&index.get(id)!==price?null:price);
  }
  return index;
}

const productKey=(p,talle=p.TALLC)=>key([p.COD_ANIO,talle,p.MODC,p.DCOD_TEM,p.DMARCA,p.RUBRO,license(p.LICENCIAS),p.DCOLORC]);
function addModulePrices(index,products,relations){
  const parents=new Map(),children=new Map();
  for(const p of products){
    if(norm(p.DCLASIFIC)==='SEGUNDA'||!p.COD_ALFA)continue;
    const id=productKey(p);
    if(Number(p.NIVEL)===950 && index.has(id))parents.set(norm(p.COD_ALFA),p);
    if(Number(p.NIVEL)===900 && norm(p.DCLASIFIC)==='PRIMERA' && !index.has(id))children.set(norm(p.COD_ALFA),p);
  }
  const linked=new Map();
  for(const [line] of relations.matchAll(/[^\r\n]+/g)){
    const [parent,child,quantity,extra]=line.split('|');
    const module=parents.get(norm(parent)),single=children.get(norm(child));
    if(!module||!single||extra!==undefined||!Number.isSafeInteger(Number(quantity))||Number(quantity)<=0)continue;
    if(productKey(module,'')!==productKey(single,''))continue;
    // El campo 11 ya es unitario. La cantidad de la relación no afecta el precio.
    const id=norm(child),price=index.get(productKey(module));
    linked.set(id,linked.has(id)&&linked.get(id)!==price?null:price);
  }
  index.linked=linked;
  return index;
}
function lookup(index,p){
  if(norm(p.DCLASIFIC)==='SEGUNDA')return {issue:'PRODBASE no distingue segunda calidad'};
  const id=productKey(p);
  const price=index.has(id)?index.get(id):index.linked?.get(norm(p.COD_ALFA));
  if(price===undefined&&index.relationUnavailable&&Number(p.NIVEL)===900)return {issue:'Sin precio directo. No se pudo leer TBL_RELACION.TXT'};
  if(price===null)return {issue:'Precios distintos en PRODBASE'};
  if(!price)return {issue:price===0?'Precio cero o inválido en PRODBASE':'Sin coincidencia en PRODBASE'};
  return {price};
}

async function download(company,products){
  const source=fashionSource(company);
  const client=new Client(30000);
  try{
    const {host,port,user,password,secure}=source;
    await client.access({host,port,user,password,secure});
    async function read(file){
      const chunks=[];
      let size=0;
      await client.downloadTo(new Writable({write(chunk,encoding,done){
        size+=chunk.length;
        if(size>80*1024*1024)return done(new Error('Archivo demasiado grande'));
        chunks.push(chunk);done();
      }}),file);
      return new TextDecoder('windows-1252').decode(Buffer.concat(chunks));
    }
    const index=indexPrices(await read(path));
    if(!index.size)throw new Error('Archivo vacío');
    try{
      const relations=await read('/productos/maestros_vicbor/TBL_RELACION.TXT');
      if(!relations.trim())throw new Error('Relaciones vacías');
      return addModulePrices(index,products,relations);
    }catch{
      index.relationUnavailable=true;
      return index;
    }
  }catch{
    throw Object.assign(new Error('No se pudo leer PRODBASE de ATOMIK. Revisá el archivo FTP y volvé a actualizar el maestro.'),{status:502});
  }finally{client.close();}
}

// Cada lectura nueva del DBI tiene su propia lista para pantalla y Excel.
const snapshots=new WeakMap();
async function forMaster(master,company){
  if(norm(company.CODIGO)!=='0')return null;
  if(!snapshots.has(master))snapshots.set(master,download(company,master.products).catch(error=>{
    snapshots.delete(master);
    throw error;
  }));
  return snapshots.get(master);
}
module.exports={indexPrices,lookup,forMaster,addModulePrices};
