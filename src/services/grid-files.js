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
function attachmentName(file,finishedAt){
 const {name,ext,base}=path.win32.parse(file);
 if(!finishedAt)return base;
 const stamp=new Intl.DateTimeFormat('sv-SE',{
  timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
 }).format(new Date(finishedAt)).replaceAll(':','-');
 return name+' - '+stamp+ext;
}
function emailFormat(format='excel',choice){
  const selected=choice??format;
  if(!['excel','pdf','both'].includes(selected)||(format!=='both'&&selected!==format))
    throw invalid('Solo se pueden adjuntar los formatos generados por la grilla.');
  return selected;
}
function files(grid){
  const {format}=options(grid.EXPORT_FORMAT,grid.PDF_GROUPING);
  const target=grid.EXPORT_PATH;
  if(!target||format!=='excel'&&!/\.xlsx$/i.test(target))throw invalid('Falta una ruta de exportación válida.');
  const dated=grid.EXPORT_FILE_AT?path.join(path.dirname(target),attachmentName(target,grid.EXPORT_FILE_AT)):target;
  return [
    ...(format==='pdf'?[]:[dated]),
    ...(format==='excel'?[]:[dated.replace(/\.xlsx$/i,'.pdf')])
  ];
}
async function generate(company,grid,data,now=new Date()){
  // Una fecha nula identifica la salida fija de la programación.
  grid.EXPORT_FILE_AT=now;
  const targets=files(grid);
  const columns=grid.rules.excelColumns;
  for(const target of targets){
    if(/\.xlsx$/i.test(target)){
      await require('./excel-service').replaceSharedExcel({...company,EXCEL_PATH:target},data,columns,grid.rules.stockTabs,now!==null,grid.rules.stockOrder);
      continue;
    }
    const buffer=await require('./stock-pdf').buildStockPdf(company,data,grid.NAME,columns,grid.PDF_GROUPING,grid.rules.pdfPalette,grid.rules.stockOrder,grid.rules.pdfHiddenStock);
    await fs.mkdir(path.dirname(target),{recursive:true});
    const temp=target+'.'+randomUUID()+'.tmp';
    try{
      await fs.writeFile(temp,buffer);
      if(now===null)await fs.rename(temp,target);
      else await fs.copyFile(temp,target,fs.constants.COPYFILE_EXCL);
    }finally{await fs.rm(temp,{force:true});}
  }
}
module.exports={groups,options,files,generate,attachmentName,emailFormat};
