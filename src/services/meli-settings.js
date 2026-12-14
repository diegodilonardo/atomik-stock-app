const units=['cm','mm','m','ft','"'];
const genders=['Hombre','Mujer','Sin género','Niños','Niñas','Sin género infantil'];
function genderFor(product){
  const sex=String(product.SEXO||'').trim().toUpperCase();
  const age=String(product.EDAD||'').trim().toUpperCase();
  const index=['MAS','FEM','UNI'].indexOf(sex);
  if(index<0)return '';
  if(age==='ADULTO')return genders[index];
  if(['KIDS','JUNIOR','BABY','TEEN','YOUTH','INFANTIL','BEBE','BEBÉ'].includes(age))return genders[index+3];
  return '';
}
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
  result.guides={};
  for(const gender of genders){
    const id=input?.guides?.[gender]??'';
    if(typeof id!=='string'||id.length>80||/[\r\n]/.test(id))throw Object.assign(new Error('Revisá la guía de '+gender),{status:400});
    result.guides[gender]=id.trim();
  }
  return result;
}
function offerFields(config,product){
  const data={grupo:product.DGRUPO,modelo:product.DMODC,marca:product.DMARCA||'ATOMIK',color:product.DCOLORC};
  const description=config['TECH-DESCRIPTION'].replace(/\{(grupo|modelo|marca|color)\}/g,(_,key)=>data[key]||'').trim();
  const {guides,...values}=config;
  const gender=genderFor(product);
  return {...values,'TECH-DESCRIPTION':description,'MAIN-BRANCH_ID':'Predeterminado',
    'SIZE_CHART-GENDER':gender,'SIZE_CHART-SIZE_GRID_ID':guides?.[gender]||''};
}
module.exports={fields,settings,offerFields,genders};
