const {compareSizes}=require('./single-stock');
const compare=new Intl.Collator('es',{numeric:true,sensitivity:'base'}).compare;
const fields={
  model:'DMODC',color:'DCOLORC',year:'COD_ANIO',season:'COD_TEM',brand:'MARCA',
  license:'LICENCIA',line:'DET_LINEA',group:'DGRUPO',subgroup:'DSUBGRUPO',
  rubro:'RUBRO',wholesale:'PRICE_WHOLESALE',public:'PRICE_PUBLIC',curve:'DTALLC'
};

const {createHash}=require('node:crypto');
function modelId(row){
  const key=[row.MARCA,row.DMODC].map(v=>String(v??'').trim().toUpperCase());
  return createHash('sha256').update(JSON.stringify(key)).digest('hex').slice(0,32);
}
function modelList(rows,criteria){
  const models=new Map();
  for(const row of [...rows].sort(stockOrder(criteria))){
    if(row.NIVEL===900 && !(row.STOCK>0))continue;
    const id=modelId(row);
    if(!models.has(id))models.set(id,{id,model:row.DMODC||'Sin modelo',brand:row.MARCA||'Sin marca'});
  }
  return [...models.values()];
}
function stockOrder(value=''){
  if(value && typeof value==='object'){
    const {criteria,models,enabled}=value;
    if(typeof criteria!=='string'||typeof enabled!=='boolean'||!Array.isArray(models)||
       models.some(id=>typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id))||
       new Set(models).size!==models.length||Object.keys(value).some(k=>!['criteria','models','enabled'].includes(k))){
      throw Object.assign(new Error('Orden manual de modelos inválido.'),{status:400});
    }
    const fallback=stockOrder(criteria);
    if(!enabled)return fallback;
    const positions=new Map(models.map((id,index)=>[id,index]));
    const cache=new WeakMap();
    function rank(row){
      if(!cache.has(row))cache.set(row,positions.get(modelId(row))??models.length);
      return cache.get(row);
    }
    return (a,b)=>rank(a)-rank(b)||fallback(a,b);
  }
  const keys=typeof value==='string' && value ? value.split(',') : [];
  const names=keys.map(key=>key.replace(/^-/,''));
  if(typeof value!=='string'||keys.length>3||new Set(names).size!==keys.length||
      names.some(name=>!Object.hasOwn(fields,name))){
    throw Object.assign(new Error('Elegí hasta tres criterios de orden sin repetir campos.'),{status:400});
  }
  const criteria=keys.concat(['model','color','curve'].filter(name=>!names.includes(name)));
  return (a,b)=>{
    for(const key of criteria){
      const name=key.replace(/^-/,'');
      const field=fields[name];
      const x=a[field],y=b[field];
      let result;
      if(name==='curve')result=compareSizes(a.NIVEL===900?a.TALLC:x||a.TALLC,b.NIVEL===900?b.TALLC:y||b.TALLC);
      else if(name==='wholesale'||name==='public')result=Number(x??0)-Number(y??0);
      else result=compare(String(x??'').trim(),String(y??'').trim());
      if(result)return key.startsWith('-')?-result:result;
    }
    return compare(a.COD_ALFA??'',b.COD_ALFA??'');
  };
}
module.exports={stockOrder,modelList};
