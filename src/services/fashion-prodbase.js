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

function lookup(index,p){
  if(norm(p.DCLASIFIC)==='SEGUNDA')return {issue:'PRODBASE no distingue segunda calidad'};
  const id=key([p.COD_ANIO,p.TALLC,p.MODC,p.DCOD_TEM,p.DMARCA,p.RUBRO,license(p.LICENCIAS),p.DCOLORC]);
  const price=index.get(id);
  if(price===null)return {issue:'Precios distintos en PRODBASE'};
  if(!price)return {issue:price===0?'Precio cero o inválido en PRODBASE':'Sin coincidencia en PRODBASE'};
  return {price};
}

async function download(company){
  const source=fashionSource(company);
  const client=new Client(30000);
  try{
    const {host,port,user,password,secure}=source;
    await client.access({host,port,user,password,secure});
    const chunks=[];
    let size=0;
    await client.downloadTo(new Writable({write(chunk,encoding,done){
      size+=chunk.length;
      if(size>80*1024*1024)return done(new Error('Archivo demasiado grande'));
      chunks.push(chunk);done();
    }}),path);
    const index=indexPrices(new TextDecoder('windows-1252').decode(Buffer.concat(chunks)));
    if(!index.size)throw new Error('Archivo vacío');
    return index;
  }catch{
    throw Object.assign(new Error('No se pudo leer PRODBASE de ATOMIK. Revisá el archivo FTP y volvé a actualizar el maestro.'),{status:502});
  }finally{client.close();}
}

// Cada lectura nueva del DBI tiene su propia lista para pantalla y Excel.
const snapshots=new WeakMap();
async function forMaster(master,company){
  if(norm(company.CODIGO)!=='0')return null;
  if(!snapshots.has(master))snapshots.set(master,download(company).catch(error=>{
    snapshots.delete(master);
    throw error;
  }));
  return snapshots.get(master);
}
module.exports={indexPrices,lookup,forMaster};
