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
async function record({op,preview,buffer}){
  const action='EXPORTED';
  try{
    const pool=await getPool();
    await pool.request().input('id',sql.UniqueIdentifier,op.id).input('company',sql.Int,op.company)
      .input('user',sql.Int,op.user).input('name',sql.NVarChar(100),op.username)
      .input('action',sql.VarChar(24),action).input('order',sql.NVarChar(255),op.order)
      .input('template',sql.NVarChar(255),op.template).input('list',sql.NVarChar(30),op.list)
      .input('products',sql.Int,op.products??null).input('pairs',sql.BigInt,op.pairs??null)
      .input('pending',sql.Int,op.pending??null)
      .input('preview',sql.NVarChar(sql.MAX),JSON.stringify(preview))
      .input('xlsx',sql.VarBinary(sql.MAX),buffer)
      .query(`INSERT dbo.MELI_HISTORY
        (ID_OPERATION,ID_EMPRESA,ID_USER,USERNAME,ACTION_NAME,ORDER_FILE,TEMPLATE_FILE,PRICE_LIST,PRODUCTS,PAIRS,PENDING,PREVIEW_JSON,OFFER_XLSX)
        SELECT @id,@company,@user,@name,@action,@order,@template,@list,@products,@pairs,@pending,@preview,@xlsx
        WHERE NOT EXISTS (SELECT 1 FROM dbo.MELI_HISTORY WITH (UPDLOCK,HOLDLOCK) WHERE ID_OPERATION=@id AND ACTION_NAME='EXPORTED')`);
    return true;
  }catch(error){logger.error({code:error.code,operation:op.id,action},'No se pudo registrar el movimiento MELI');return false;}
}
// Antes se guardaban la revisión, el archivo y la descarga en eventos separados.
const exportsQuery=`WITH deliveries AS (
  SELECT d.ID_EVENT,d.CREATED_AT,d.ID_OPERATION,d.USERNAME,d.ORDER_FILE,d.TEMPLATE_FILE,
    d.PRICE_LIST,d.PRODUCTS,d.PAIRS,d.PENDING,p.PREVIEW_JSON,x.OFFER_XLSX,
    ROW_NUMBER() OVER(PARTITION BY d.ID_OPERATION ORDER BY d.ID_EVENT) AS position
  FROM dbo.MELI_HISTORY d
  CROSS APPLY (
    SELECT TOP 1 f.ID_EVENT,f.OFFER_XLSX FROM dbo.MELI_HISTORY f
    WHERE f.ID_OPERATION=d.ID_OPERATION AND f.ID_EMPRESA=d.ID_EMPRESA AND f.ID_USER=d.ID_USER
      AND f.ID_EVENT<=d.ID_EVENT AND f.OFFER_XLSX IS NOT NULL
      AND f.ACTION_NAME IN ('GENERATED','EXPORTED') ORDER BY f.ID_EVENT DESC
  ) x
  CROSS APPLY (
    SELECT TOP 1 r.PREVIEW_JSON FROM dbo.MELI_HISTORY r
    WHERE r.ID_OPERATION=d.ID_OPERATION AND r.ID_EMPRESA=d.ID_EMPRESA AND r.ID_USER=d.ID_USER
      AND r.ID_EVENT<=x.ID_EVENT AND r.PREVIEW_JSON IS NOT NULL
      AND r.ACTION_NAME IN ('REVIEW','EXPORTED') ORDER BY r.ID_EVENT DESC
  ) p
  WHERE d.ID_EMPRESA=@company AND (@actor IS NULL OR d.ID_USER=@actor)
    AND d.ACTION_NAME IN ('EXPORTED','DELIVERED')
)`;
async function list(req){
  const pool=await getPool();
  const page=Number(req.query.page||1);
  if(!Number.isInteger(page)||page<1||page>1000000)throw Object.assign(new Error('Página inválida'),{status:400});
  const result=await pool.request().input('company',sql.Int,req.company.ID_EMPRESA)
    .input('actor',sql.Int,req.user.role==='ADMIN'?null:req.user.id).input('offset',sql.Int,(page-1)*50)
    .query(`${exportsQuery} SELECT CREATED_AT,ID_OPERATION,USERNAME,ORDER_FILE,TEMPLATE_FILE,PRICE_LIST,PRODUCTS,PAIRS,PENDING,1 AS CAN_RESTORE
      FROM deliveries WHERE position=1
      ORDER BY ID_EVENT DESC OFFSET @offset ROWS FETCH NEXT 51 ROWS ONLY`);
  return {rows:result.recordset.slice(0,50),more:result.recordset.length>50};
}
async function restore(req,id){
  const missing=()=>Object.assign(new Error('Revisión no disponible.'),{status:404});
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))throw missing();
  const pool=await getPool();
  const result=await pool.request().input('id',sql.UniqueIdentifier,id)
    .input('company',sql.Int,req.company.ID_EMPRESA).input('actor',sql.Int,req.user.role==='ADMIN'?null:req.user.id)
    .query(`${exportsQuery} SELECT CREATED_AT,ORDER_FILE,TEMPLATE_FILE,PRICE_LIST,PREVIEW_JSON,OFFER_XLSX
      FROM deliveries WHERE position=1 AND ID_OPERATION=@id`);
  const row=result.recordset[0];
  if(!row)throw missing();
  const preview=JSON.parse(row.PREVIEW_JSON);
  const op={id,company:req.company.ID_EMPRESA,user:req.user.id,username:req.user.username,
    order:row.ORDER_FILE,template:row.TEMPLATE_FILE,list:row.PRICE_LIST,products:preview.rows.length,
    pairs:preview.totalPairs,pending:preview.rows.filter(r=>r.issues.length).length};
  return {preview,op,buffer:row.OFFER_XLSX,date:row.CREATED_AT};
}
module.exports={operation,record,list,restore};
