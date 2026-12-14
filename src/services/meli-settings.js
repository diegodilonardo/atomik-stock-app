const units=['cm','mm','m','ft','"'];
const fields=[
  ['VARIATIONS-FABRIC_DESIGN','Diseño de tela','Lisa',['Lisa','Geométrico','Animal print']],
  ...[['HEIGHT','Altura',15],['WIDTH','Ancho',22],['LENGTH','Largo',32],['WEIGHT','Peso',0.7]].flatMap(([key,label,value])=>[
    ['VARIATIONS-PACKAGE_'+key,label+' del paquete',value],
    ['VARIATIONS-PACKAGE_'+key+'-UNIT','Unidad de '+label.toLowerCase(),key==='WEIGHT'?'kg':'cm',key==='WEIGHT'?['kg','g','lb','mg','oz']:units]
  ]),
  ['TAX-IVA','IVA del producto','21%',['10.5%','21%']],
  ['BUYING_TERMS-REPLENISHABLE','Resurtible todo el año','No',['No','Sí']],
  ['BUYING_TERMS-MINIMUM_AMOUNT_OF_PURCHASE','Cantidad mínima de compra',1],
  ['BUYING_TERMS-ORDER_MULTIPLE','Múltiplo de compra',1],
  ['LEGAL-NATIONAL','Origen del producto','Importado',['Importado','Nacional','Ensamblado en Tierra del Fuego']],
  ['TECH-WIDTH_TYPE','Tipo de ancho','Estándar',['Estándar','Estrecho','Ancho','Extra ancho']],
  ['TECH-DESCRIPTION','Descripción','{grupo} {modelo} {marca} {color}']
];
function settings(input=null){
  const result={};
  for(const [key,label,initial,options] of fields){
    const value=input===null?initial:input?.[key];
    const valid=options?options.includes(value):typeof initial==='number'
      ?Number.isFinite(value)&&value>0&&(!key.startsWith('BUYING_TERMS')||Number.isSafeInteger(value))
      :typeof value==='string'&&value.trim()&&value.length<=1000&&!/[{}]/.test(value.replace(/\{(grupo|modelo|marca|color)\}/g,''));
    if(!valid)throw Object.assign(new Error('Revisá el campo '+label+'.'),{status:400});
    result[key]=value;
  }
  return result;
}
function offerFields(config,product){
  const data={grupo:product.DGRUPO,modelo:product.DMODC,marca:product.DMARCA||'ATOMIK',color:product.DCOLORC};
  const description=config['TECH-DESCRIPTION'].replace(/\{(grupo|modelo|marca|color)\}/g,(_,key)=>data[key]||'').trim();
  return {...config,'TECH-DESCRIPTION':description};
}
module.exports={fields,settings,offerFields};
