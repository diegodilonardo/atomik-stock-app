const {sql,getPool}=require('../db/pool');
const {withCompanyLock}=require('./daily-job');
const {getGrid}=require('./grid-service');
const {getCompany}=require('./company-service');
async function runGridAction(companyId,gridId,version,action,req){
 if(!['generate','email'].includes(action)||!Number.isInteger(version))throw Object.assign(new Error('Acción o versión inválida'),{status:400});
 return withCompanyLock(companyId,async()=>{
  const grid=await getGrid(companyId,gridId),company=await getCompany(companyId);
  if(req)require("./grid-permissions").checkGrid(req,grid);
  if(grid.VERSION!==version)throw Object.assign(new Error('La grilla cambió. Volvé a seleccionarla.'),{status:409});
  if(!grid.EXPORT_PATH)throw Object.assign(new Error('Guardá primero la carpeta de destino en la programación.'),{status:400});
  const pool=await getPool();
  const request=()=>pool.request().input('id',sql.Int,grid.ID_GRID).input('company',sql.Int,companyId);
  if(action==='generate'){
   await request().query("UPDATE dbo.STOCK_GRIDS SET EXPORT_STATUS='RUNNING',EXPORT_ERROR=NULL,EXPORT_FINISHED_AT=NULL WHERE ID_GRID=@id AND ID_EMPRESA=@company");
   let error=null;
   try{
    await require('./grid-scheduler').refreshExportPath(pool,grid);
    const {data}=await require('./stock-rules').queryStock(company,grid.rules);
    await require('./grid-files').generate(company,grid,data);
   }catch(e){error=String(e.message).slice(0,2000);}
   await request().input('fileAt',sql.DateTimeOffset,error?null:grid.EXPORT_FILE_AT).input('error',sql.NVarChar(2000),error).query(`UPDATE dbo.STOCK_GRIDS SET EXPORT_STATUS=CASE WHEN @error IS NULL THEN 'SUCCESS' ELSE 'ERROR' END,EXPORT_FILE_AT=@fileAt,EXPORT_ERROR=@error,EXPORT_FINISHED_AT=SYSDATETIMEOFFSET() WHERE ID_GRID=@id AND ID_EMPRESA=@company`);
   return {grid:await getGrid(companyId,gridId),ok:!error,message:error?'No se pudo generar: '+error:'Exportación guardada en la carpeta de destino. No se envió correo.'};
  }
  if(grid.EXPORT_STATUS!=='SUCCESS')throw Object.assign(new Error('Generá la grilla correctamente antes de enviar el correo.'),{status:400});
  let error=null;
  try{
   await require('./grid-email').sendGridEmail(company,grid,await require('./smtp-settings').settings(companyId));
  }catch(e){error=String(e.message).slice(0,1000);}
  await request().input('error',sql.NVarChar(1000),error).query(`UPDATE dbo.STOCK_GRIDS SET EMAIL_STATUS=CASE WHEN @error IS NULL THEN 'SENT' ELSE 'ERROR' END,EMAIL_ERROR=@error,EMAIL_SENT_AT=CASE WHEN @error IS NULL THEN SYSDATETIMEOFFSET() ELSE NULL END WHERE ID_GRID=@id AND ID_EMPRESA=@company`);
  return {grid:await getGrid(companyId,gridId),ok:!error,message:error?'No se confirmó el correo: '+error:'Correo aceptado por el servidor SMTP.'};
 });
}
module.exports={runGridAction};
