(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./fashion-tabs'));
  else root.StockTabs=factory(root.FashionTabs);
})(this,function(names){
  const types=['MODULOS','SUELTOS'];
  function normalize(tabs=[]){
    const fail=()=>{throw Object.assign(new Error('Revisá los tipos, nombres y códigos de las solapas de stock.'),{status:400});};
    if(!Array.isArray(tabs))fail();
    if(!tabs.length)return [];
    const labels=names.normalize(tabs.map(tab=>tab?.name));
    const seen=new Set();
    return tabs.map(({type,codes},i)=>{
      if(type==='ACCIONADO')type='MODULOS'; // Grillas anteriores
      if(!types.includes(type)||!Array.isArray(codes)||[...types,'MÓDULOS','CONSOLIDADO'].includes(labels[i].toUpperCase()))fail();
      for(const code of codes){
        if(typeof code!=='string'||!code.trim()||code!==code.trim()||code.length>30||seen.has(code))fail();
        seen.add(code);
      }
      return {name:labels[i],type,codes:[...codes]};
    });
  }
  function split(rows,tabs){
    const custom=normalize(tabs).map(tab=>({...tab,rows:[]}));
    const modules={type:'MODULOS',name:'MODULOS',rows:[]};
    const singles={type:'SUELTOS',name:'SUELTOS',rows:[]};
    // Reutilizar una solapa de módulos creada antes de la separación automática.
    let actioned=custom.find(tab=>tab.type==='MODULOS' && tab.name.toUpperCase()==='ACCIONADO');
    const customActioned=Boolean(actioned);
    if(!actioned){
      const collision=custom.some(tab=>tab.name.toUpperCase()==='ACCIONADO');
      actioned={name:'ACCIONADO',type:'ACCIONADO',rows:[]};
      if(collision){
        let n=1;
        do { actioned.name='ACCIONADO ('+(++n)+')'; }
        while(custom.some(tab=>tab.name.toUpperCase()===actioned.name));
      }

    }
    const assigned=new Map();
    for(const tab of custom)for(const code of tab.codes)assigned.set(code,tab);
    for(const row of rows){
      const type=row.NIVEL===900?'SUELTOS':'MODULOS';
      if(type==='SUELTOS'&&!(row.STOCK>0))continue;
      const tab=assigned.get(row.COD_ALFA);
      const confirmed=type==='MODULOS' && (row.WEB_CLASSIFICATION??row.CLASSIFICATION)==='ACCIONADO';
      const fallback=confirmed?actioned:type==='SUELTOS'?singles:modules;
      (tab?.type===type?tab:fallback).rows.push(row);
    }
    return [...custom,modules,...(customActioned?[]:[actioned]),singles].filter(tab=>tab.rows.length);
  }
  return {types,normalize,split};
});
