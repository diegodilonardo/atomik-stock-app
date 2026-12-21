const express = require('express');
const { buildWorkbook, replaceSharedExcel } = require('../services/excel-service');
const path = require('node:path');
const { requireFiles, getCompany } = require('../services/company-service');
const { requireRole } = require('../middleware/auth');
const { withCompanyLock } = require('../services/daily-job');
const { normalizeRules, queryStock } = require('../services/stock-rules');
const { getGrid } = require('../services/grid-service');

const { attachmentName } = require('../services/grid-files');
const router = express.Router();

router.get('/simple', readSimpleExport);
router.post('/simple', readSimpleExport);
async function readSimpleExport(req, res, next) {
  try {
    const { data } = await queryStock(req.company, normalizeRules(req.method==='POST'?{...req.query,excludedCodes:req.body?.excludedCodes}:req.query));
    const book = await require('../services/simple-stock-excel').buildSimpleStock(req.company, data);
    const buffer = await book.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`Stock-simple-${req.company.CODIGO}.xlsx`)}`);
    res.send(Buffer.from(buffer));
  } catch (error) { next(error); }
}

router.get('/download', readGridExport);
router.post('/download', readGridExport);
async function readGridExport(req, res, next) {
  try {
    const grid = req.query.gridId ? await getGrid(req.user.companyId, req.query.gridId, req.company) : null;
    const rules = grid ? grid.rules : normalizeRules(req.method==='POST'?{...req.query,stockOrder:req.body?.stockOrder??req.query.stockOrder,stockTabs:req.body?.stockTabs,excludedCodes:req.body?.excludedCodes}:req.query);
    const { data } = await queryStock(req.company, rules);
    if(req.query.format==='pdf'){
      if(!grid)return res.status(400).json({error:'Elegí una grilla guardada.'});
      const buffer=await require('../services/stock-pdf').buildStockPdf(req.company,data,grid.NAME,rules.excelColumns,req.query.grouping??grid.PDF_GROUPING,rules.pdfPalette,rules.stockOrder,rules.pdfHiddenStock);
      const filename=grid.NAME.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_')+'.pdf';
      res.setHeader('Content-Type','application/pdf');
      res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(attachmentName(filename,new Date())));
      return res.send(buffer);
    }
    const workbook = await buildWorkbook(req.company, data, rules.excelColumns, rules.stockTabs, rules.stockOrder);
    const filename = grid ? `${grid.NAME.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')}.xlsx`
      : path.win32.basename(req.company.EXCEL_PATH || `Stock-${req.company.CODIGO}.xlsx`);
    const buffer = await workbook.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(attachmentName(filename,new Date()))}`);
    res.send(Buffer.from(buffer));
  } catch (error) { next(error); }
}

router.post('/shared', requireRole('ADMIN'), async (req, res, next) => {
  try {
    requireFiles(req.company);
    const excelPath = await withCompanyLock(req.user.companyId, async () => replaceSharedExcel(await getCompany(req.user.companyId)));
    res.json({ excelUpdated: true, excelPath });
  } catch (error) { next(error); }
});

module.exports = router;
