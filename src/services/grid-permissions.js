const {brandName}=require('./brand-access');
const actions=['create','edit','archive','schedule','generate','email','draft','refreshStock'];
const denied=()=>Object.assign(new Error('No tenés permiso para esta acción en esta grilla.'),{status:403});
function serializePermissions(req,home){
  const map=req.body.gridPermissions;
  if(map===undefined)return null;
  if(!req.user.isSuperAdmin)throw denied();
  const ids=[home,...(Array.isArray(req.body.companyIds)?req.body.companyIds:[])].map(String);
  if(!map||typeof map!=='object'||Array.isArray(map)||Object.entries(map).some(([id,list])=>
    !ids.includes(id)||!Array.isArray(list)||list.some(key=>!actions.includes(key))))
    throw Object.assign(new Error('Permisos de grilla inválidos'),{status:400});
  return JSON.stringify(map);
}
function resolvePermissions(user,json){
  if(user.isSuperAdmin)return actions;
  return JSON.parse(json||'{}')[user.companyId] ?? (user.role==='ADMIN'?actions:[]);
}
function permit(action){
  return (req,res,next)=>req.user.gridActions.includes(action)?next():res.status(403).json({error:denied().message});
}
function canManage(user,company,grid){
  if(grid.ID_EMPRESA!==user.companyId)return false;
  if(user.role==='ADMIN')return true;
  const assignedFolder=grid.SCHEDULE_OWNER==null && grid.EXPORT_DIRECTORY &&
    user.gridActions?.includes('schedule') && (!grid.EMAIL_ENABLED||user.gridActions.includes('email'));
  return grid.CREATED_BY===user.id && Boolean(!grid.EXPORT_PATH||grid.SCHEDULE_OWNER===user.id||assignedFolder) &&
    (!company.allowedBrands || (grid.rules.brand.length>0 && grid.rules.brand.every(b=>company.allowedBrands.includes(brandName(b)))));
}
function checkGrid(req,grid){
  if(!canManage(req.user,req.company,grid))throw denied();
}
function limitRules(company,rules){
  if(!company.allowedBrands)return;
  if(!rules.brand.length)rules.brand=company.allowedBrands.slice();
  if(!rules.brand.length||rules.brand.some(b=>!company.allowedBrands.includes(brandName(b))))throw denied();
}
function present(grid,req){
  const manage=canManage(req.user,req.company,grid);
  if(req.user.role==='ADMIN')return grid;
  if(manage&&req.user.gridActions.some(a=>['schedule','generate','email','draft'].includes(a)))return {...grid,canManage:true};
  const view=require('./grid-service').scopedGrid(grid,req.company);
  if(!view)return null;
  const {ID_GRID,NAME,VERSION,rules}=view;
  return {ID_GRID,NAME,VERSION,rules,PDF_GROUPING:view.PDF_GROUPING,canManage:manage};
}
async function verifySchedule(pool,grid){
  if(!grid.SCHEDULE_OWNER)return;
  const {sql}=require('../db/pool');
  const row=(await pool.request().input('id',sql.Int,grid.SCHEDULE_OWNER)
    .query('SELECT ID_EMPRESA,EXTRA_COMPANIES,BRANDS_BY_COMPANY,GRID_PERMISSIONS,ROLE FROM dbo.USERS WHERE ID_USER=@id AND ACTIVE=1')).recordset[0];
  const companyId=grid.ID_EMPRESA;
  if(!row||![row.ID_EMPRESA,...JSON.parse(row.EXTRA_COMPANIES)].includes(companyId))throw denied();
  const allowedBrands=JSON.parse(row.BRANDS_BY_COMPANY)[companyId];
  const user={id:grid.SCHEDULE_OWNER,companyId,role:allowedBrands?'CONSULTA':row.ROLE};
  const permissions=resolvePermissions(user,row.GRID_PERMISSIONS);
  if(!canManage(user,{allowedBrands},grid)||!permissions.includes('schedule')||
      (grid.EMAIL_ENABLED&&!permissions.includes('email')))throw denied();
}
module.exports={actions,serializePermissions,resolvePermissions,permit,checkGrid,limitRules,present,verifySchedule,denied};
