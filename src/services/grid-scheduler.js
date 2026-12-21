const cron = require('node-cron');
const { sql, getPool } = require('../db/pool');
const { getCompany, normalizeFile } = require('./company-service');
const { queryStock, invalid } = require('./stock-rules');
const { getGrid } = require('./grid-service');
const { withCompanyLock } = require('./daily-job');
const { generate } = require('./grid-files');
const logger = require('../utils/logger');
const TIMEZONE = 'America/Argentina/Buenos_Aires';

function scheduleForUser(body,grid,user){
  if(user.role==='ADMIN')return validateSchedule(body,grid);
  // A delegated user may reuse the assigned folder, never supply a new server path.
  const path=grid.EXPORT_DIRECTORY||require('node:path').resolve(__dirname,'../../output/grillas',
    String(user.companyId),String(user.id),grid.ID_GRID+'.xlsx');
  const schedule=validateSchedule({...body,path},grid);
  if(!schedule.enabled && grid.EXPORT_DIRECTORY)schedule.directory=grid.EXPORT_DIRECTORY;
  return schedule;
}

function validateSchedule(body, grid) {
  if (typeof body.enabled !== 'boolean') throw invalid('Indique si la exportacion esta activa');
  if (!body.enabled) return { enabled: false, time: null, path: null };
  if (typeof body.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.time)) throw invalid('Indique una hora valida');
  let path, directory;
  let value=String(body.path||'').trim();
  if(!/\.xlsx$/i.test(value) && grid){
    const win=require('node:path').win32;
    const folder=value.replace(/[\\]+$/,'');
    try{normalizeFile(win.join(folder,'check.xlsx'));}catch(error){throw invalid(error.message);}
    if(!win.isAbsolute(value)||(!/^[A-Za-z]:\\/.test(value)&&!value.startsWith('\\\\')))throw invalid('Indicá una carpeta completa de Windows o de red.');
    directory=win.normalize(value);
    let name=String(grid.NAME||'Grilla').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').replace(/[. ]+$/,'').slice(0,120)||'Grilla';
    value=win.join(directory,name+'.xlsx');
  }
  try { path = normalizeFile(value); } catch (error) { throw invalid(error.message); }
  if (!/\.xlsx$/i.test(path)) throw invalid('La ruta debe terminar en .xlsx');
  return { enabled: true, time: body.time, path, ...(directory?{directory}:{}) };
}

async function refreshExportPath(pool, grid) {
  if (!grid.EXPORT_DIRECTORY) return;
  const {path} = validateSchedule({enabled:true,time:'00:00',path:grid.EXPORT_DIRECTORY},grid);
  if (path === grid.EXPORT_PATH) return;
  await pool.request().input('id',sql.Int,grid.ID_GRID).input('company',sql.Int,grid.ID_EMPRESA)
    .input('path',sql.NVarChar(400),path)
    .query(`UPDATE dbo.STOCK_GRIDS SET EXPORT_PATH=@path,EXPORT_STATUS=NULL
      WHERE ID_GRID=@id AND ID_EMPRESA=@company`);
  grid.EXPORT_PATH=path;
  grid.EXPORT_STATUS=null;
}

function localClock(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(now).map(part => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

function rescheduleDate(grid,schedule,now=new Date()){
  const clock=localClock(now);
  return schedule.enabled && schedule.time!==grid.EXPORT_TIME && schedule.time>clock.time
    ? clock.date : null;
}

async function runScheduledExports(now = new Date()) {
  const clock = localClock(now), pool = await getPool();
  const due = await pool.request().input('date', sql.Date, clock.date).input('time', sql.Char(5), clock.time)
    .query(`SELECT G.ID_EMPRESA,G.ID_GRID FROM dbo.STOCK_GRIDS G JOIN dbo.EMPRESAS E ON E.ID_EMPRESA=G.ID_EMPRESA
      WHERE E.ACTIVE=1 AND G.ACTIVE=1 AND G.EXPORT_ENABLED=1 AND G.EXPORT_TIME<=@time
      AND (G.EXPORT_LAST_DATE IS NULL OR G.EXPORT_LAST_DATE<@date)`);
  for (const item of due.recordset) {
    try {
      await withCompanyLock(item.ID_EMPRESA, async () => {
        const grid = await getGrid(item.ID_EMPRESA, item.ID_GRID);
        const company = await getCompany(item.ID_EMPRESA);
        const claim = await pool.request().input('id', sql.Int, grid.ID_GRID).input('date', sql.Date, clock.date).input('time', sql.Char(5), clock.time)
          .query(`UPDATE dbo.STOCK_GRIDS SET EXPORT_LAST_DATE=@date,EXPORT_STATUS='RUNNING',EXPORT_ERROR=NULL,EXPORT_FINISHED_AT=NULL,EMAIL_STATUS=NULL,EMAIL_ERROR=NULL,EMAIL_SENT_AT=NULL
            OUTPUT INSERTED.ID_GRID WHERE ID_GRID=@id AND ACTIVE=1 AND EXPORT_ENABLED=1 AND EXPORT_TIME<=@time
            AND (EXPORT_LAST_DATE IS NULL OR EXPORT_LAST_DATE<@date)`);
        if (!claim.recordset.length) return;
        let error = null;
        try {
          await require("./grid-permissions").verifySchedule(pool,grid);
          await refreshExportPath(pool,grid);
          const { data } = await queryStock(company, grid.rules);
          await generate(company,grid,data,null);
        } catch (failure) { error = String(failure.message).slice(0, 2000); }
        const finished=await pool.request().input('id', sql.Int, grid.ID_GRID).input('fileAt',sql.DateTimeOffset,error?null:grid.EXPORT_FILE_AT).input('error', sql.NVarChar(2000), error)
          .query(`UPDATE dbo.STOCK_GRIDS SET EXPORT_STATUS=CASE WHEN @error IS NULL THEN 'SUCCESS' ELSE 'ERROR' END,
            EXPORT_FILE_AT=@fileAt,EXPORT_ERROR=@error,EXPORT_FINISHED_AT=SYSDATETIMEOFFSET()
            OUTPUT INSERTED.EXPORT_FINISHED_AT WHERE ID_GRID=@id`);
        if(!error && grid.EMAIL_ENABLED){
          grid.EXPORT_FINISHED_AT=finished.recordset[0].EXPORT_FINISHED_AT;
          let mailError=null;
          try{await require('./grid-email').sendGridEmail(company,grid,await require('./smtp-settings').settings(company.ID_EMPRESA));}
          catch(failure){mailError=String(failure.message).slice(0,1000);}
          await pool.request().input('id',sql.Int,grid.ID_GRID).input('error',sql.NVarChar(1000),mailError)
            .query(`UPDATE dbo.STOCK_GRIDS SET EMAIL_STATUS=CASE WHEN @error IS NULL THEN 'SENT' ELSE 'ERROR' END,
              EMAIL_ERROR=@error,EMAIL_SENT_AT=CASE WHEN @error IS NULL THEN SYSDATETIMEOFFSET() ELSE NULL END WHERE ID_GRID=@id`);
          if(mailError)logger.warn({gridId:grid.ID_GRID},'Exportacion generada, correo no confirmado');
        }
        if (error) logger.error({ gridId: grid.ID_GRID, error }, 'Fallo la exportacion programada');
        else logger.info({ gridId: grid.ID_GRID }, 'Grilla exportada');
      });
    } catch (error) { logger.warn({ gridId: item.ID_GRID, error: error.message }, 'Exportacion pendiente'); }
  }
}

function startGridScheduler() {
  const run = () => runScheduledExports().catch(error => logger.error({ err: error }, 'Fallo el programador de grillas'));
  cron.schedule('* * * * *', run, { timezone: TIMEZONE, noOverlap: true });
  run();
}
module.exports = { validateSchedule, scheduleForUser, refreshExportPath, localClock, rescheduleDate, runScheduledExports, startGridScheduler };
