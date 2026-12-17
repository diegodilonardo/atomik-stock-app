const {compareSizes}=require('./single-stock');
const compare=new Intl.Collator('es',{numeric:true,sensitivity:'base'}).compare;
const fields={
  model:'DMODC',color:'DCOLORC',year:'COD_ANIO',season:'COD_TEM',brand:'MARCA',
  license:'LICENCIA',line:'DET_LINEA',group:'DGRUPO',subgroup:'DSUBGRUPO',
  rubro:'RUBRO',wholesale:'PRICE_WHOLESALE',public:'PRICE_PUBLIC',curve:'DTALLC'
};

function stockOrder(value=''){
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
module.exports={stockOrder};
