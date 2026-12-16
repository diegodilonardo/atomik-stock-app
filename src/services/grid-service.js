const { sql, getPool } = require('../db/pool');
const { normalizeRules, invalid } = require('./stock-rules');

function serializeGrid(row) {
  const { RULES_JSON, ...grid } = row;
  return { ...grid, rules: normalizeRules(JSON.parse(RULES_JSON), true) };
}

function scopedGrid(grid,company){
  if(!company?.allowedBrands)return grid;
  const {brandName}=require('./brand-access');
  const brand=grid.rules.brand.filter(name=>company.allowedBrands.includes(brandName(name)));
  if(grid.rules.brand.length&&!brand.length)return null;
  return {ID_GRID:grid.ID_GRID,NAME:grid.NAME,PDF_GROUPING:grid.PDF_GROUPING,VERSION:grid.VERSION,rules:{...grid.rules,brand}};
}

async function getGrid(companyId, id, company) {
  if (!/^\d+$/.test(String(id)) || Number(id) < 1 || Number(id) > 2147483647) throw invalid('Grilla invalida');
  const pool = await getPool();
  const result = await pool.request().input('company', sql.Int, companyId).input('id', sql.Int, Number(id))
    .query('SELECT * FROM dbo.STOCK_GRIDS WHERE ID_EMPRESA=@company AND ID_GRID=@id AND ACTIVE=1');
  if (!result.recordset[0]) throw Object.assign(new Error('Grilla inexistente'), { status: 404 });
  const grid=scopedGrid(serializeGrid(result.recordset[0]),company);
  if(!grid)throw Object.assign(new Error('Grilla inexistente'),{status:404});
  return grid;
}

module.exports = { getGrid, serializeGrid, scopedGrid };
