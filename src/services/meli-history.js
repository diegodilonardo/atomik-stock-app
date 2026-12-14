const {sql,getPool}=require('../db/pool');
const {randomUUID}=require('node:crypto');
const logger=require('../utils/logger');

function operation(req){
  function filename(header){
    try{return require('node:path').win32.basename(decodeURIComponent(req.get(header)||'')).slice(0,255);}
    catch{return '';}
  }
  return {id:randomUUID(),company:req.company.ID_EMPRESA,user:req.user.id,username:req.user.username,
    order:filename('X-Order-File'),template:filename('X-Template-File'),list:String(req.query.list||'').trim().slice(0,30)};
}
async function record(op,action,detail=null,{preview,buffer}={}){
  if(!op)return;
  try{
    const pool=await getPool();
    await pool.request().input('id',sql.UniqueIdentifier,op.id).input('company',sql.Int,op.company)
      .input('user',sql.Int,op.user).input('name',sql.NVarChar(100),op.username)
      .input('action',sql.VarChar(24),action).input('order',sql.NVarChar(255),op.order)
      .input('template',sql.NVarChar(255),op.template).input('list',sql.NVarChar(30),op.list)
      .input('products',sql.Int,op.products??null).input('pairs',sql.BigInt,op.pairs??null)
      .input('pending',sql.Int,op.pending??null).input('detail',sql.NVarChar(1500),detail?.slice(0,1500)||null)
      .input('preview',sql.NVarChar(sql.MAX),preview?JSON.stringify(preview):null)
      .input('xlsx',sql.VarBinary(sql.MAX),buffer||null)
      .query(`INSERT dbo.MELI_HISTORY
        (ID_OPERATION,ID_EMPRESA,ID_USER,USERNAME,ACTION_NAME,ORDER_FILE,TEMPLATE_FILE,PRICE_LIST,PRODUCTS,PAIRS,PENDING,DETAIL,PREVIEW_JSON,OFFER_XLSX)
        VALUES (@id,@company,@user,@name,@action,@order,@template,@list,@products,@pairs,@pending,@detail,@preview,@xlsx)`);
    return true;
  }catch(error){logger.error({code:error.code,operation:op.id,action},'No se pudo registrar el movimiento MELI');return false;}
}
async function list(req){
  const pool=await getPool();
  const page=Number(req.query.page||1);
  if(!Number.isInteger(page)||page<1||page>1000000)throw Object.assign(new Error('Página inválida'),{status:400});
  const result=await pool.request().input('company',sql.Int,req.company.ID_EMPRESA)
    .input('actor',sql.Int,req.user.role==='ADMIN'?null:req.user.id).input('offset',sql.Int,(page-1)*50)
    .query(`SELECT CREATED_AT,ID_OPERATION,USERNAME,ACTION_NAME,ORDER_FILE,TEMPLATE_FILE,PRICE_LIST,PRODUCTS,PAIRS,PENDING,DETAIL,
      CASE WHEN EXISTS (SELECT 1 FROM dbo.MELI_HISTORY p WHERE p.ID_OPERATION=h.ID_OPERATION
        AND p.ID_EMPRESA=@company AND (@actor IS NULL OR p.ID_USER=@actor) AND p.PREVIEW_JSON IS NOT NULL)
        THEN 1 ELSE 0 END AS CAN_RESTORE
      FROM dbo.MELI_HISTORY h WHERE ID_EMPRESA=@company AND (@actor IS NULL OR ID_USER=@actor)
      ORDER BY ID_EVENT DESC OFFSET @offset ROWS FETCH NEXT 51 ROWS ONLY`);
  return {rows:result.recordset.slice(0,50),more:result.recordset.length>50};
}
async function restore(req,id){
  const missing=()=>Object.assign(new Error('Revisión no disponible.'),{status:404});
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))throw missing();
  const pool=await getPool();
  const result=await pool.request().input('id',sql.UniqueIdentifier,id)
    .input('company',sql.Int,req.company.ID_EMPRESA).input('actor',sql.Int,req.user.role==='ADMIN'?null:req.user.id)
    .query(`SELECT TOP 1 CREATED_AT,ORDER_FILE,TEMPLATE_FILE,PRICE_LIST,PREVIEW_JSON
      FROM dbo.MELI_HISTORY WHERE ID_OPERATION=@id AND ID_EMPRESA=@company
      AND (@actor IS NULL OR ID_USER=@actor) AND PREVIEW_JSON IS NOT NULL ORDER BY ID_EVENT;
      SELECT TOP 1 OFFER_XLSX FROM dbo.MELI_HISTORY WHERE ID_OPERATION=@id AND ID_EMPRESA=@company
      AND (@actor IS NULL OR ID_USER=@actor) AND OFFER_XLSX IS NOT NULL ORDER BY ID_EVENT DESC`);
  const row=result.recordsets[0][0];
  if(!row)throw missing();
  const preview=JSON.parse(row.PREVIEW_JSON);
  const op={id,company:req.company.ID_EMPRESA,user:req.user.id,username:req.user.username,
    order:row.ORDER_FILE,template:row.TEMPLATE_FILE,list:row.PRICE_LIST,products:preview.rows.length,
    pairs:preview.totalPairs,pending:preview.rows.filter(r=>r.issues.length).length};
  return {preview,op,buffer:result.recordsets[1][0]?.OFFER_XLSX,date:row.CREATED_AT};
}
module.exports={operation,record,list,restore};
