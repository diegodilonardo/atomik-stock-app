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
    const defaults=types.map(type=>({type,name:type,rows:[]}));
    const assigned=new Map();
    for(const tab of custom)for(const code of tab.codes)assigned.set(code,tab);
    for(const row of rows){
      const type=row.NIVEL===900?'SUELTOS':'MODULOS';
      if(type==='SUELTOS'&&!(row.STOCK>0))continue;
      const tab=assigned.get(row.COD_ALFA);
      (tab?.type===type?tab:defaults[types.indexOf(type)]).rows.push(row);
    }
    return [...custom,...defaults].filter(tab=>tab.rows.length);
  }
  return {types,normalize,split};
});
