const {sql}=require('../db/pool');
const brandName=value=>String(value??'').trim().toUpperCase()||'SIN MARCA';

function serializeBrands(req,home) {
  const map=req.body.brandsByCompany;
  if(map===undefined)return null;
  if(!req.user.isSuperAdmin)throw Object.assign(new Error('Solo el superadministrador puede asignar marcas'),{status:403});
  const invalid=()=>Object.assign(new Error('Elegí al menos una marca por empresa o marcá Todas las marcas.'),{status:400});
  if(!map||typeof map!=='object'||Array.isArray(map))throw invalid();
  const result={};
  for(const [id,brands] of Object.entries(map)){
    if(![home,...(Array.isArray(req.body.companyIds)?req.body.companyIds:[])].some(n=>String(n)===id)||
       !Array.isArray(brands)||!brands.length||brands.some(b=>typeof b!=='string'||!b.trim()||b.length>150))throw invalid();
    result[id]=[...new Set(brands.map(brandName))];
  }
  return JSON.stringify(result);
}
function bindAccess(request,company){
  return request.input('allowedBrands',sql.NVarChar(sql.MAX),JSON.stringify(company.allowedBrands??null));
}
const brandCondition=(alias='')=>`(@allowedBrands=N'null' OR UPPER(COALESCE(NULLIF(LTRIM(RTRIM(${alias}MARCA)),''),N'Sin marca')) COLLATE Latin1_General_100_BIN2 IN (SELECT value FROM OPENJSON(NULLIF(@allowedBrands,N'null'))))`;
const priceCondition=`(@allowedBrands=N'null' OR EXISTS (SELECT 1 FROM dbo.STOCK_CURRENT B WHERE B.ID_EMPRESA=P.ID_EMPRESA AND B.COD_ALFA=P.COD_ALFA AND B.NIVEL=P.NIVEL AND B.DEPOSITO=P.DEPOSITO AND ${brandCondition('B.')}))`;
function visibleProducts(products,company){
  const allowed=company.allowedBrands;
  return allowed ? products.filter(p=>allowed.includes(brandName(p.DMARCA))) : products;
}
module.exports={brandName,serializeBrands,bindAccess,brandCondition,priceCondition,visibleProducts};
