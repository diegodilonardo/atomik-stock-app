const ExcelJS = require('exceljs');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { requireFiles } = require('./company-service');
const { loadImageIndex, embedProductImages } = require('./product-images');
const { applyOriginalFormat } = require('./excel-format');

const COLORS = {
  navy: 'FF17365D', blue: 'FF1F4E78', lightBlue: 'FFD9EAF7',
  white: 'FFFFFFFF', gray: 'FFF2F2F2', border: 'FFB7C9D6'
};

function pairDistribution(row) {
  const sizes = ['01','02','03','04','05','06','07','08','10','12','14','15','16','17','18','19','20','21','22','23','24','25','26','27','28','29','30','31','32','33','34','35','36','37','38','39','40','41','42','43','44','45','46','47','48','49','50','_2XL','_3XL','_L','_M','_S','_XL','_XS'];
  return sizes.map((size) => Number(row[`T${size}`] || 0)).filter((qty) => qty > 0).join(',');
}

function curveLabel(row) {
  const text = String(row.DTALLC || '');
  const numbers = text.match(/\d+/g) || [];
  return numbers.length >= 2 ? `${numbers[0]}-${numbers[1]}` : (row.TALLC || text);
}

function baseRow(row, isModule, factor) {
  const pairs = Number(row.PARES || 1);
  const wholesale = Number(row.PRECIO || 0) / pairs;
  return [
    'No Existe la Imagen', String(row.COD_ALFA || '').slice(0, 2), row.DMODC, row.DCOLORC,
    isModule ? curveLabel(row) : row.TALLC,
    isModule ? pairDistribution(row) : '1', row.SEXO, row.EDAD, row.DISCIPLINA || '',
    row.CODIGO, row.COD_ALFA, 0, Number(row.STOCK), null,
    wholesale, Math.round(row.PRICE_PUBLIC ?? wholesale * factor), null,
    Number(row.PRECIO), '', pairs
  ];
}

function configureSheet(sheet, title, tableName, rows, isModule, includeDiscount, factor) {
  const headers = ['IMAGEN','AÑO','MODELO','COLOR',isModule ? 'CURVA' : 'TALLE','PARES POR TALLE',
    'SEXO','EDAD','DISCIPLINA','CODIGO','CODIGO ALFA','PEDIDO','STOCK','TOTAL PARES',
    'PRECIO MAYORISTA','PRECIO PUBLICO','SUBTOTAL','PRECIO','NOMBRE IMAGEN','PARES'];
  if (includeDiscount) headers.push('DESCUENTO_ESPECIAL');

  sheet.mergeCells(1, 2, 1, includeDiscount ? 22 : 21);
  const titleCell = sheet.getCell('B1');
  titleCell.value = title;
  titleCell.font = { bold: true, color: { argb: COLORS.white }, size: 16 };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navy } };
  sheet.getRow(1).height = 30;

  const tableRows = rows.map((row) => {
    const values = baseRow(row, isModule, factor);
    if (includeDiscount) values.push(Number(row.DTOESP || 0));
    return values;
  });
  if (tableRows.length === 0) tableRows.push(new Array(headers.length).fill(null));

  sheet.addTable({
    name: tableName,
    ref: 'B2',
    headerRow: true,
    totalsRow: false,
    style: { theme: 'TableStyleLight15', showRowStripes: true },
    columns: headers.map((name) => ({ name, filterButton: true })),
    rows: tableRows
  });

  const endRow = 2 + tableRows.length;
  for (let rowNumber = 3; rowNumber <= endRow; rowNumber += 1) {
    sheet.getRow(rowNumber).height = 69;
    sheet.getCell(rowNumber, 15).value = { formula: `M${rowNumber}*U${rowNumber}`, result: 0 };
    sheet.getCell(rowNumber, 18).value = { formula: `M${rowNumber}*U${rowNumber}*P${rowNumber}`, result: 0 };
    sheet.getCell(rowNumber, 13).dataValidation = {
      type: 'custom', allowBlank: true,
      formulae: [`AND(ISNUMBER(M${rowNumber}),M${rowNumber}=INT(M${rowNumber}),M${rowNumber}>=0,M${rowNumber}<=MAX(0,$N${rowNumber}))`],
      errorStyle: 'stop', showErrorMessage: true, errorTitle: 'Pedido invalido',
      error: 'Ingrese un numero entero entre cero y el stock disponible de esta fila.',
      showInputMessage: true, promptTitle: 'Cantidad a pedir',
      prompt: 'El pedido no puede superar el stock. Para modulos, ingrese cantidad de modulos.'
    };
    for (let col = 2; col <= (includeDiscount ? 22 : 21); col += 1) {
      const cell = sheet.getCell(rowNumber, col);
      cell.alignment = { vertical: 'middle', horizontal: col === 4 ? 'left' : 'center', wrapText: true };
      cell.border = {
        bottom: { style: 'thin', color: { argb: COLORS.border } }
      };
    }
    for (const col of [14, 15, 21]) sheet.getCell(rowNumber, col).numFmt = '#,##0';
    for (const col of [16, 17, 18, 19]) sheet.getCell(rowNumber, col).numFmt = '$#,##0.00';
  }

  sheet.views = [{ state: 'frozen', xSplit: 1, ySplit: 2, topLeftCell: 'B3', activeCell: 'B3' }];
  const widths = [3.7,13.9,10.9,22.3,16.7,16.6,15.7,11,16,16.3,15.7,15.7,12.3,12.2,18.2,22.7,22.7,22.7,19.4,12,21,16];
  widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width; });
  sheet.getColumn(11).hidden = true;
  sheet.getColumn(12).hidden = true;
  sheet.getColumn(19).hidden = true;
  sheet.getColumn(20).hidden = true;
  sheet.getColumn(21).hidden = true;
  sheet.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

function configureSummary(sheet) {
  sheet.getColumn('C').width = 18.3; sheet.getColumn('D').width = 11;
  sheet.getColumn('E').width = 34; sheet.getColumn('F').width = 14.5; sheet.getColumn('G').width = 47.5;
  sheet.mergeCells('D2:E2'); sheet.mergeCells('D3:E3');
  sheet.getCell('C2').value = 'CLIENTE'; sheet.getCell('F2').value = 'SUCURSAL';
  sheet.getCell('C3').value = 'OBSERVACION'; sheet.getCell('F3').value = 'CODIGO SUCURSAL';
  for (const cell of ['C2','F2','C3','F3']) {
    sheet.getCell(cell).font = { bold: true, color: { argb: COLORS.white } };
    sheet.getCell(cell).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.blue } };
    sheet.getCell(cell).alignment = { vertical: 'middle', horizontal: 'center' };
  }
  for (const cell of ['D2','G2','D3','G3']) {
    sheet.getCell(cell).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.lightBlue } };
    sheet.getCell(cell).border = { bottom: { style: 'thin', color: { argb: COLORS.blue } } };
  }
  const summary = [
    ['LÍNEA','SKU ','CANTIDAD DE MODULOS ','PARES','IMPORTE'],
    // Placeholder rows acquire the reference styles before fillStockSummary.
    ...Array.from({length:4},()=>Array(5).fill(null))
  ];
  summary.forEach((values, index) => {
    const row = 5 + index;
    values.forEach((value, colIndex) => {
      const cell = sheet.getCell(row, 3 + colIndex);
      if (typeof value === 'string' && value.startsWith('=')) cell.value = { formula: value.slice(1), result: 0 };
      else cell.value = value;
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = { top: { style: 'thin', color: { argb: COLORS.border } }, bottom: { style: 'thin', color: { argb: COLORS.border } } };
    });
  });
  for (const cell of sheet.getRow(5).eachCell ? ['C5','D5','E5','F5','G5'] : []) {
    sheet.getCell(cell).font = { bold: true, color: { argb: COLORS.white } };
    sheet.getCell(cell).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navy } };
  }
  for (const cell of ['C9','D9','E9','F9','G9']) sheet.getCell(cell).font = { bold: true };
  for (const cell of ['G6','G7','G8','G9']) sheet.getCell(cell).numFmt = '$#,##0.00';
  sheet.getCell('H9').value = '+ IVA';
  sheet.getCell('H9').font = { bold: true };
}

async function buildWorkbook(company, rows = null, excelColumns, stockTabs, stockOrder) {
  if (!Number.isInteger(company?.ID_EMPRESA)) throw new Error('Empresa invalida');
  const data = rows || (await require('./stock-rules').queryStock(company, {})).data;
  if (data.some(row => row.ID_EMPRESA !== company.ID_EMPRESA)) throw new Error('El Excel contiene datos de otra empresa');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = `Gestion Stock - ${company.NOMBRE}`;
  workbook.created = new Date();
  workbook.calcProperties.fullCalcOnLoad = true;
  const tabs=require('../../public/js/stock-tabs').split(data,stockTabs);
  const byProduct=require('./stock-order').stockOrder(stockOrder);
  for(const [i,tab] of tabs.entries()){
    tab.rows.sort(byProduct);
    const {type,name,rows}=tab;
    const single=type==='SUELTOS';
    if(single&&!excelColumns?.includes('singlesList')){
      Object.assign(tab,require('./singles-excel').configureSingles(workbook,rows,company,name));
    }else{
      const sheet=workbook.addWorksheet(name);
      sheet.stockType=type;
      sheet.singlesList=single;
      const table=name===type?{MODULOS:'MODULOS',ACCIONADO:'FUERA_DE_LINEA',SUELTOS:'SUELTOS_LISTA'}[type]:'StockTab_'+i;
      tab.photos=single?rows.map(row=>({...row,PARES:1})):rows;
      configureSheet(sheet,'GRILLA '+company.NOMBRE+' '+name+' - STOCK',table,tab.photos,!single,false,company.PUBLIC_PRICE_FACTOR);
      if(single)tab.refs=rows.map((row,j)=>({code:row.CODIGO,alfa:row.COD_ALFA,address:'M'+(j+3),price:row.PRICE_WHOLESALE??Number(row.PRECIO||0)}));
    }
    tab.ref="'"+name.replaceAll("'","''")+"'!";
  }
  configureSummary(workbook.addWorksheet('RESUMEN'));
  const order = workbook.addWorksheet('PEDIDO');
  order.addRow(['CODIGO', 'COD_ALFA', 'CANTIDAD']);
  const consolidated = workbook.addWorksheet('CONSOLIDADO', { state: 'hidden' });
  let targetRow = 1;
  for(const tab of tabs){
    tab.first=targetRow;
    if(tab.refs){
      for(const ref of tab.refs){
        consolidated.getCell(targetRow,1).value=ref.code;
        consolidated.getCell(targetRow,2).value=ref.alfa;
        consolidated.getCell(targetRow,3).value={formula:tab.ref+ref.address,result:0};
        consolidated.getCell(targetRow,4).value={formula:'C'+targetRow+'*'+ref.price,result:0};
        targetRow++;
      }
    }else{
      for(let i=3;i<tab.rows.length+3;i++,targetRow++){
        for(const [col,source] of [[1,'K'],[2,'L'],[3,'M']]){
          consolidated.getCell(targetRow,col).value={formula:'IF('+tab.ref+'M'+i+'>0,'+tab.ref+source+i+',0)',result:0};
        }
      }
    }
    tab.last=targetRow-1;
  }
  const lastOrderRow=Math.max(1,targetRow-1);
  const summary=workbook.getWorksheet('RESUMEN');
  // Use ordinary formulas: a FILTER spill is not reliably preserved by all
  // Excel versions/readers. Rank requested items and look up each complete row.
  for (let row = 1; row < targetRow; row++) {
    consolidated.getCell(row, 5).value = { formula: `${row === 1 ? '0' : `E${row - 1}`}+IF(C${row}>0,1,0)`, result: 0 };
    consolidated.getCell(row, 6).value = { formula: `IF(C${row}>0,E${row},0)`, result: 0 };
    const outputRow = row + 1;
    order.getCell(outputRow, 4).value = {
      formula: `IF(${row}<='CONSOLIDADO'!$E$${lastOrderRow},MATCH(${row},'CONSOLIDADO'!$F$1:$F$${lastOrderRow},0),"")`, result: ''
    };
    for (const col of ['A', 'B', 'C']) order.getCell(`${col}${outputRow}`).value = {
      formula: `IF($D${outputRow}="","",INDEX('CONSOLIDADO'!$${col}$1:$${col}$${lastOrderRow},$D${outputRow}))`, result: ''
    };
  }
  applyOriginalFormat(workbook);
  fillStockSummary(summary,tabs,Boolean(stockTabs?.length));
  order.getColumn(4).hidden=true;
  const pictures=!excelColumns||excelColumns.includes('image');
  const index=pictures?await loadImageIndex(company.IMAGE_DIRECTORY):new Map();
  const imageCache=new Map();
  for(const tab of tabs){
    const sheet=workbook.getWorksheet(tab.name);
    if(pictures)await embedProductImages(workbook,sheet,tab.photos,company.IMAGE_DIRECTORY,index,imageCache,company,{optimize:true});
    require('./excel-columns').applyColumns(workbook,excelColumns,{[tab.type]:tab.photos},sheet);
    if(tab.type==='SUELTOS'){
      for(const [i,product] of tab.photos.entries()){
        if(!product.ACTIONED_SINGLE)continue;
        const first=product.EXCEL_IMAGE_ROW||i+3;
        for(let n=first;n<first+(product.EXCEL_IMAGE_SPAN||1);n++){
          sheet.getRow(n).eachCell(cell=>{
            if(cell.isMerged&&cell.master!==cell)return;
            if(cell.protection?.locked===false)return;
            cell.style={...cell.style,fill:{type:'pattern',pattern:'solid',fgColor:{argb:'FFFFF0CD'}}};
          });
        }
      }
    }
    // ExcelJS does not escape apostrophes in print-area defined names.
    if(tab.name.includes("'")){
      delete sheet.pageSetup.printArea;
      delete sheet.pageSetup.printTitlesRow;
      delete sheet.pageSetup.printTitlesColumn;
    }
  }
  return workbook;
}

function fillStockSummary(sheet,tabs,custom){
  const list=custom?tabs:['MODULOS','ACCIONADO','SUELTOS'].map(type=>tabs.find(t=>t.type===type));
  const styles=[6,9].map(row=>[3,4,5,6,7,8].map(col=>structuredClone(sheet.getCell(row,col).style)));
  if(custom)sheet.getColumn(3).width=34;
  for(let i=0;i<Math.max(4,list.length+1);i++){
    const n=i+6,tab=list[i],total=i===list.length;
    const row=sheet.getRow(n);
    row.hidden=!total&&!tab;
    let values=[null,0,0,0,0,null];
    const formula=expression=>({formula:expression,result:0});
    if(total){
      values=['TOTAL ',...['D','E','F','G'].map(c=>i?formula('SUM('+c+'6:'+c+(n-1)+')'):0),'+ IVA'];
    }else if(tab){
      const range=c=>'CONSOLIDADO!'+c+tab.first+':'+c+tab.last;
      const qty=tab.refs?range('C'):tab.ref+'M:M';
      values=[tab.name,formula('COUNTIF('+qty+',">0")'),tab.refs?'NO APLICA':formula('SUM('+qty+')'),
        formula('SUM('+(tab.refs?qty:tab.ref+'O:O')+')'),formula('SUM('+(tab.refs?range('D'):tab.ref+'R:R')+')'),null];
    }
    values.forEach((value,j)=>{
      const cell=row.getCell(j+3);
      cell.style=structuredClone(styles[Number(total)][j]);
      cell.value=value;
    });
  }
}

async function replaceSharedExcel(company, rows = null, excelColumns, stockTabs, exclusive=false, stockOrder) {
  requireFiles(company);
  const outputDirectory = path.win32.dirname(company.EXCEL_PATH);
  await fs.mkdir(outputDirectory, { recursive: true });
  const target = company.EXCEL_PATH;
  const suffix = crypto.randomUUID();
  const temp = path.join(outputDirectory, `.~atomik-${suffix}.xlsx`);
  const backup = `${target}.bak`;
  const workbook = await buildWorkbook(company, rows, excelColumns, stockTabs, stockOrder);
  if(exclusive){
    try{
      await workbook.xlsx.writeFile(temp);
      await fs.copyFile(temp,target,fs.constants.COPYFILE_EXCL);
      return target;
    }finally{await fs.rm(temp,{force:true});}
  }
  await workbook.xlsx.writeFile(temp);
  let hadTarget = false;
  try {
    await fs.access(target);
    hadTarget = true;
    await fs.rm(backup, { force: true });
    await fs.rename(target, backup);
    await fs.rename(temp, target);
    await fs.rm(backup, { force: true });
  } catch (error) {
    if (!hadTarget && error.code === 'ENOENT') await fs.rename(temp, target);
    else {
      try { await fs.access(backup); await fs.rename(backup, target); } catch {}
      try { await fs.rm(temp, { force: true }); } catch {}
      throw error;
    }
  }
  return target;
}

module.exports = { buildWorkbook, replaceSharedExcel, pairDistribution, curveLabel };
