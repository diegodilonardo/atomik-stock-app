const express = require('express');
const { sql, getPool } = require('../db/pool');
const {permit,checkGrid,limitRules,present,denied}=require('../services/grid-permissions');
const { normalizeRules, invalid, validatePriceList } = require('../services/stock-rules');
const { getGrid, serializeGrid } = require('../services/grid-service');
const router = express.Router();
const { scheduleForUser, rescheduleDate } = require('../services/grid-scheduler');
const { withCompanyLock } = require('../services/daily-job');

router.put('/:id/schedule', permit('schedule'), async (req, res, next) => {
  try {

    const email=require('../services/grid-email').validateEmail(req.body);
    const content=require('../services/grid-email').validateContent(req.body);
    if (!Number.isInteger(req.body.version)) throw invalid('Version invalida');
    const result = await withCompanyLock(req.user.companyId, async () => {
      const grid=await getGrid(req.user.companyId, req.params.id);
      checkGrid(req,grid);
      if(email.enabled&&!req.user.gridActions.includes('email'))throw denied();
      const delegated=req.user.role!=='ADMIN';
      const {format,grouping}=require('../services/grid-files').options(req.body.format??grid.EXPORT_FORMAT,req.body.grouping??grid.PDF_GROUPING);
      const emailFormat=require('../services/grid-files').emailFormat(format,
        req.body.emailFormat??(format===grid.EXPORT_FORMAT?grid.EMAIL_FORMAT:null));
      const schedule=scheduleForUser(req.body,grid,req.user);
      const pool = await getPool();
      return pool.request().input('company', sql.Int, req.user.companyId).input('id', sql.Int, Number(req.params.id))
        .input('version', sql.Int, req.body.version).input('user', sql.Int, req.user.id)
        .input('owner',sql.Int,delegated?req.user.id:null)
        .input('format',sql.VarChar(5),format).input('grouping',sql.VarChar(10),grouping)
        .input('emailFormat',sql.VarChar(5),emailFormat)
        .input('enabled', sql.Bit, schedule.enabled).input('time', sql.Char(5), schedule.time)
        .input('rearmDate',sql.Date,rescheduleDate(grid,schedule))
        .input('path', sql.NVarChar(400), schedule.path)
        .input('subject',sql.NVarChar(250),content.subject).input('body',sql.NVarChar(sql.MAX),content.text)
        .input('directory',sql.NVarChar(400),schedule.directory||null)
        .input('emailEnabled',sql.Bit,email.enabled).input('recipients',sql.NVarChar(4000),email.recipients)
        .query(`UPDATE dbo.STOCK_GRIDS SET SCHEDULE_OWNER=@owner,EXPORT_FORMAT=@format,PDF_GROUPING=@grouping,EXPORT_STATUS=CASE WHEN EXPORT_FORMAT<>@format OR PDF_GROUPING<>@grouping OR ISNULL(EXPORT_PATH,'')<>ISNULL(@path,'') THEN NULL ELSE EXPORT_STATUS END,EXPORT_ENABLED=@enabled,EXPORT_TIME=@time,EXPORT_PATH=@path,EXPORT_DIRECTORY=@directory,EMAIL_ENABLED=@emailEnabled,EMAIL_RECIPIENTS=@recipients,EMAIL_SUBJECT=@subject,EMAIL_BODY=@body,
          EMAIL_FORMAT=@emailFormat,EXPORT_LAST_DATE=CASE WHEN EXPORT_LAST_DATE=@rearmDate THEN NULL ELSE EXPORT_LAST_DATE END,
          UPDATED_BY=@user,UPDATED_AT=SYSDATETIME(),VERSION=VERSION+1
          OUTPUT INSERTED.* WHERE ID_EMPRESA=@company AND ID_GRID=@id AND ACTIVE=1 AND VERSION=@version`);
    });
    if (!result.recordset.length) return res.status(409).json({ error: 'La grilla cambio. Volve a abrirla.' });
    res.json(present(serializeGrid(result.recordset[0]),req));
  } catch (error) {
    if ([2601,2627].includes(error.number)) return res.status(409).json({ error: 'Otra grilla activa ya exporta a esa ruta. Elegi otro nombre de archivo.' });
    next(error);
  }
});

for(const action of ['generate','email'])router.post('/:id/'+action,permit(action),async(req,res,next)=>{
 try{res.json(await require('../services/grid-manual-actions').runGridAction(req.user.companyId,req.params.id,req.body.version,action,req));}catch(error){next(error);}
});
router.post('/:id/email-draft',permit('draft'),async(req,res,next)=>{
 try{
  const message=await withCompanyLock(req.user.companyId,async()=>{
   const grid=await getGrid(req.user.companyId,req.params.id);
   checkGrid(req,grid);
   if(grid.VERSION!==req.body.version)throw Object.assign(new Error('La grilla cambió. Volvé a seleccionarla.'),{status:409});
   const company=await require('../services/company-service').getCompany(req.user.companyId);
   const smtp=await require('../services/smtp-settings').publicSettings(req.user.companyId);
   return require('../services/grid-email').buildGridDraft(company,grid,smtp.from);
  });
  res.set('Content-Type','message/rfc822').set('Content-Disposition','attachment; filename="Grilla-'+Number(req.params.id)+'.eml"').send(message);
 }catch(error){next(error);}
});
async function scopeSharedExclusions(grids,req){
  if(!req.company.allowedBrands)return;
  const shared=grids.filter(g=>g.canManage===false && (g.rules.excludedCodes?.length||g.rules.stockTabs?.length));
  if(!shared.length)return;
  const {bindAccess,brandCondition}=require('../services/brand-access');
  const pool=await getPool();
  const result=await bindAccess(pool.request(),req.company)
    .input('company',sql.Int,req.user.companyId)
    .input('codes',sql.NVarChar(sql.MAX),JSON.stringify([...new Set(shared.flatMap(g=>[...(g.rules.excludedCodes||[]),...(g.rules.stockTabs||[]).flatMap(t=>t.codes)]))]))
    .query(`SELECT DISTINCT COD_ALFA FROM dbo.STOCK_CURRENT WHERE ID_EMPRESA=@company AND ${brandCondition()}
      AND COD_ALFA IN (SELECT value FROM OPENJSON(@codes))`);
  const visible=new Set(result.recordset.map(row=>row.COD_ALFA));
  for(const g of shared){
    if(g.rules.excludedCodes)g.rules.excludedCodes=g.rules.excludedCodes.filter(code=>visible.has(code));
    for(const tab of g.rules.stockTabs||[])tab.codes=tab.codes.filter(code=>visible.has(code));
  }
}
router.get('/', async (req, res, next) => {
  try {
    const pool = await getPool();
    const result = await pool.request().input('company', sql.Int, req.user.companyId)
      .query('SELECT * FROM dbo.STOCK_GRIDS WHERE ID_EMPRESA=@company AND ACTIVE=1 ORDER BY NAME');
    const data=result.recordset.map(serializeGrid).map(grid=>present(grid,req)).filter(Boolean);
    await scopeSharedExclusions(data,req);
    res.json({data});
  } catch (error) { next(error); }
});

router.get('/:id', async (req, res, next) => {
  try { const view=present(await getGrid(req.user.companyId, req.params.id),req);
    if(!view)return res.sendStatus(404);
    await scopeSharedExclusions([view],req);
    res.json(view); } catch (error) { next(error); }
});

function validateBody(body) {
  if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 150) throw invalid('Ingrese un nombre de hasta 150 caracteres');
  if (!body.rules) throw invalid('Indique las reglas de la grilla');
  return { name: body.name.trim(), rules: normalizeRules(body.rules, true) };
}

for (const method of ['post', 'put']) router[method](method === 'post' ? '/' : '/:id', permit(method==='post'?'create':'edit'), async (req, res, next) => {
  try {
    await withCompanyLock(req.user.companyId, async () => {
    const body = validateBody(req.body);
    const grouping = req.body.grouping === undefined ? null
      : require('../services/grid-files').options('pdf',req.body.grouping).grouping;
    limitRules(req.company,body.rules);
    body.rules = await validatePriceList(req.user.companyId, body.rules,req.company);
    if (method === 'put') checkGrid(req,await getGrid(req.user.companyId, req.params.id));
    if (method === 'put' && (!Number.isInteger(req.body.version) || req.body.version < 1)) throw invalid('Version de grilla invalida');
    const pool = await getPool();
    const request = pool.request().input('company', sql.Int, req.user.companyId).input('user', sql.Int, req.user.id)
      .input('grouping',sql.VarChar(10),grouping)
      .input('name', sql.NVarChar(150), body.name).input('rules', sql.NVarChar(sql.MAX), JSON.stringify(body.rules));
    let result;
    if (method === 'post') result = await request.query(`INSERT dbo.STOCK_GRIDS(ID_EMPRESA,NAME,RULES_JSON,PDF_GROUPING,CREATED_BY,UPDATED_BY)
      OUTPUT INSERTED.* VALUES(@company,@name,@rules,COALESCE(@grouping,'none'),@user,@user)`);
    else result = await request.input('id', sql.Int, Number(req.params.id)).input('version', sql.Int, req.body.version)
      .query(`UPDATE dbo.STOCK_GRIDS SET NAME=@name,RULES_JSON=@rules,PDF_GROUPING=COALESCE(@grouping,PDF_GROUPING),EXPORT_STATUS=NULL,UPDATED_BY=@user,UPDATED_AT=SYSDATETIME(),VERSION=VERSION+1
        OUTPUT INSERTED.* WHERE ID_EMPRESA=@company AND ID_GRID=@id AND ACTIVE=1 AND VERSION=@version`);
    if (!result.recordset[0]) return res.status(409).json({ error: 'La grilla cambio. Volve a abrirla antes de guardar.' });
    res.status(method === 'post' ? 201 : 200).json(present(serializeGrid(result.recordset[0]),req));
    });
  } catch (error) {
    if ([2601,2627].includes(error.number)) return res.status(409).json({ error: 'Ya existe una grilla con ese nombre en la empresa' });
    next(error);
  }
});

router.delete('/:id', permit('archive'), async (req, res, next) => {
  try {
    await withCompanyLock(req.user.companyId, async () => {
    const grid = await getGrid(req.user.companyId, req.params.id);
    checkGrid(req,grid);
    if (req.body.version !== grid.VERSION) return res.status(409).json({ error: 'La grilla cambio. Volve a abrirla antes de anular.' });
    const pool = await getPool();
    const result = await pool.request().input('company', sql.Int, req.user.companyId).input('id', sql.Int, grid.ID_GRID)
      .input('user', sql.Int, req.user.id).input('version', sql.Int, grid.VERSION)
      .query(`UPDATE dbo.STOCK_GRIDS SET ACTIVE=0,UPDATED_BY=@user,UPDATED_AT=SYSDATETIME(),VERSION=VERSION+1
        OUTPUT INSERTED.ID_GRID
        WHERE ID_EMPRESA=@company AND ID_GRID=@id AND ACTIVE=1 AND VERSION=@version`);
    if (!result.recordset.length) return res.status(409).json({ error: 'La grilla cambio. Volve a abrirla.' });
    res.status(204).end();
    });
  } catch (error) { next(error); }
});

module.exports = router;
