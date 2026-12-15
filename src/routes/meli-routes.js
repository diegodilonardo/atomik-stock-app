const express=require('express'),crypto=require('node:crypto');
const service=require('../services/meli-offer');
const history=require('../services/meli-history');
const {fields,settings}=require('../services/meli-settings');
const current=company=>settings(company.MELI_SETTINGS?JSON.parse(company.MELI_SETTINGS):null);
const {sql,getPool}=require('../db/pool');
const router=express.Router(),sessions=new Map();
router.use((req,res,next)=>req.company.allowedBrands?res.sendStatus(403):next());
const fail=message=>Object.assign(new Error(message),{status:400});
router.use((req,res,next)=>String(req.company.CODIGO)==='0'?next():res.status(403).json({error:'Esta exportación está disponible para ATOMIK.'}));
router.get('/settings',(req,res)=>res.json({fields,values:current(req.company),editable:req.user.role==='ADMIN'}));
router.put('/settings',require('../middleware/auth').requireRole('ADMIN'),async(req,res)=>{
  const values=settings(req.body?.values||{});
  const pool=await getPool();
  await pool.request().input('company',sql.Int,req.company.ID_EMPRESA)
    .input('values',sql.NVarChar(sql.MAX),JSON.stringify(values))
    .query('UPDATE dbo.EMPRESAS SET MELI_SETTINGS=@values WHERE ID_EMPRESA=@company');
  res.json({values});
});
function session(req){
  const item=sessions.get(req.params.token);
  if(!item||item.expires<Date.now()||item.user!==req.user.id||item.company!==req.company.ID_EMPRESA)throw fail('La revisión venció. Volvé a cargar los archivos.');
  return item;
}
router.get('/history',async(req,res)=>res.json(await history.list(req)));
function openReview(req,res,{preview,op,buffer,date}){
    for(const [key,item] of sessions)if(item.expires<Date.now()||item.user===req.user.id)sessions.delete(key);
    if(sessions.size>=10)throw fail('Hay muchas revisiones en curso. Intentá nuevamente en unos minutos.');

  const token=crypto.randomUUID();
  sessions.set(token,{user:req.user.id,company:req.company.ID_EMPRESA,expires:Date.now()+20*60000,preview,op,buffer,exported:Boolean(buffer)});
  res.set('Cache-Control','no-store').json({token,...preview,rows:preview.rows.map(({cells,...row})=>row),
    ready:Boolean(buffer),date,order:op.order,list:op.list});
}
router.post('/history/:id/restore',async(req,res)=>{
  const result=await history.restore(req,req.params.id);
  openReview(req,res,result);
});
router.post('/preview',express.raw({type:'application/octet-stream',limit:'80mb'}),async(req,res,next)=>{
  const op=history.operation(req);
  try{
    const orders=await service.readOrder(req.body);
    const sources=await service.readSources(req.company);
    const master=await require('../services/fashion-master').loadMaster(false,req.company);
    const pool=await getPool();
    const factors=await pool.request().input('company',sql.Int,req.company.ID_EMPRESA).query('SELECT * FROM dbo.COMPANY_PRICE_FACTORS WHERE ID_EMPRESA=@company');
    const list=String(req.query.list||'').trim();
    if(list.length>30)throw fail('Lista inválida.');
    const preview=service.prepareProducts(orders,sources,master.products,req.company,factors.recordset,list,current(req.company));
    Object.assign(op,{products:preview.rows.length,pairs:preview.totalPairs,pending:preview.rows.filter(r=>r.issues.length).length});
    openReview(req,res,{op,preview});
  }catch(e){next(e);}
});
router.post('/:token/template',express.raw({type:'application/octet-stream',limit:'10mb'}),async(req,res,next)=>{
  let item;
  try{
    item=session(req);
    if(item.preview.errors.length||!item.preview.rows.length)throw fail('Corregí los problemas de relación o maestro antes de descargar para no omitir productos.');
    if(item.buffer)throw fail("Ya existe una oferta para esta revisión.");
    item.buffer=await service.buildOffer(req.body,item.preview);
    res.json({ready:true});
  }catch(e){next(e);}
});
router.get('/:token/download',(req,res,next)=>{
  try{const item=session(req);if(!item.buffer)throw fail('Cargá la plantilla primero.');
    res.setHeader('Cache-Control','no-store');
    res.once('finish',()=>{
      if(req.method!=='GET'||res.statusCode!==200||item.exported||item.saving)return;
      item.saving=history.record(item).then(saved=>{
        item.exported=saved;
        item.saving=null;
      });
    });
    res.setHeader('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition','attachment; filename="Oferta-Mercado-Libre.xlsx"');res.send(item.buffer);
  }catch(e){next(e);}
});
router.get('/:token/export-status',async(req,res)=>{
  const item=session(req);
  await item.saving;
  res.set('Cache-Control','no-store').json({saved:item.exported});
});
module.exports=router;
