const fs=require('node:fs/promises');
const {randomUUID}=require('node:crypto');
const path=require('node:path');
const {invalid}=require('./stock-rules');

const groups={
  none:null, line:['DET_LINEA','LÍNEA'], group:['DGRUPO','GRUPO'],
  subgroup:['DSUBGRUPO','SUBGRUPO'], license:['LICENCIA','LICENCIA']
};
function options(format='excel',grouping='none'){
  if(!['excel','pdf','both'].includes(format)||typeof grouping!=='string'||!Object.hasOwn(groups,grouping))
    throw invalid('Formato o agrupamiento inválido.');
  return {format,grouping};
}
function files(grid){
  const {format}=options(grid.EXPORT_FORMAT,grid.PDF_GROUPING);
  const target=grid.EXPORT_PATH;
  if(!target||format!=='excel'&&!/\.xlsx$/i.test(target))throw invalid('Falta una ruta de exportación válida.');
  return [
    ...(format==='pdf'?[]:[target]),
    ...(format==='excel'?[]:[target.replace(/\.xlsx$/i,'.pdf')])
  ];
}
async function generate(company,grid,data){
  const targets=files(grid);
  const columns=grid.rules.excelColumns;
  for(const target of targets){
    if(/\.xlsx$/i.test(target)){
      await require('./excel-service').replaceSharedExcel({...company,EXCEL_PATH:target},data,columns,grid.rules.stockTabs);
      continue;
    }
    const buffer=await require('./stock-pdf').buildStockPdf(company,data,grid.NAME,columns,grid.PDF_GROUPING);
    await fs.mkdir(path.dirname(target),{recursive:true});
    const temp=target+'.'+randomUUID()+'.tmp';
    try{
      await fs.writeFile(temp,buffer);
      await fs.rename(temp,target);
    }finally{await fs.rm(temp,{force:true});}
  }
}
module.exports={groups,options,files,generate};
