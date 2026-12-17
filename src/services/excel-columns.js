const KEYS = ['image','year','model','color','curve','pairs','sex','age','discipline','wholesale','public','base','brand','license','hideStockModules','hideStockActioned','hideStockSingles','singlesList'];
const DEFAULTS = KEYS.filter(key => !['base','brand','license','hideStockModules','hideStockActioned','hideStockSingles','singlesList'].includes(key));
function normalizeColumns(value) {
  if (!Array.isArray(value) || value.some(key => !KEYS.includes(key))) throw Object.assign(new Error('Columnas de Excel invalidas'), {status:400});
  return [...new Set(value)];
}
function applyColumns(book, selection, products, target) {
  if (selection === undefined) return;
  const selected = new Set(normalizeColumns(selection));
  const maps = { MODULOS: {image:2,year:3,model:4,color:5,curve:6,pairs:7,sex:8,age:9,discipline:10,wholesale:16,public:17},
    ACCIONADO: {image:2,year:3,model:4,color:5,curve:6,pairs:7,sex:8,age:9,discipline:10,wholesale:16,public:17},
    SUELTOS: {image:2,year:3,model:4,color:5,sex:6,age:7,discipline:8,wholesale:9,public:10} };
  if((target || book.getWorksheet('SUELTOS'))?.singlesList)maps.SUELTOS={...maps.MODULOS};
  for (const [name,map] of Object.entries(maps)) {
    if(target && target.stockType!==name)continue;
    const sheet=target||book.getWorksheet(name);
    if (!sheet) continue;
    const stockKey={MODULOS:'hideStockModules',ACCIONADO:'hideStockActioned',SUELTOS:'hideStockSingles'}[name];
    const hideRow=i=>selected.has(name==='MODULOS'&&products[name][i]?.WEB_CLASSIFICATION==='ACCIONADO'?'hideStockActioned':stockKey);
    const rowVisibility=name==='MODULOS'&&products[name].length>0;
    if(name==='SUELTOS'&&!sheet.singlesList){for(const row of products.SUELTOS)sheet.getRow(row.EXCEL_IMAGE_ROW+1).hidden=selected.has(stockKey);}
    else sheet.getColumn(14).hidden=rowVisibility?products[name].every((_,i)=>hideRow(i)):selected.has(stockKey);
    if(selected.has(stockKey)||(rowVisibility&&selected.has('hideStockActioned'))){
      const validateOrder=cell=>{
        cell.dataValidation={type:'custom',allowBlank:true,formulae:[`AND(ISNUMBER(${cell.address}),${cell.address}=INT(${cell.address}),${cell.address}>=0)`],
          showErrorMessage:true,errorStyle:'stop',errorTitle:'Pedido inválido',error:'Ingresá una cantidad entera mayor o igual a cero.',
          showInputMessage:true,promptTitle:'Cantidad a pedir',prompt:'Ingresá una cantidad entera mayor o igual a cero.'};
      };
      if(name==='SUELTOS'&&!sheet.singlesList){
        for(const product of products.SUELTOS){
          const start=product.EXCEL_IMAGE_ROW;
          // Only the size cells contain stock; metadata and merged totals are retained.
          sheet.getRow(start+2).eachCell(cell=>{
            if(cell.dataValidation?.type){sheet.getCell(start+1,cell.col).value=null;validateOrder(cell);}
          });
          sheet.getCell(start+1,11).value=null;
        }
      }else{
        for(let r=3;r<=sheet.rowCount;r++){
          if(rowVisibility&&!hideRow(r-3))continue;
          sheet.getCell(r,14).value=null;
          const order=sheet.getCell(r,13);if(order.dataValidation?.type)validateOrder(order);
        }
      }
    }
    for(const [key,col] of Object.entries(map)) sheet.getColumn(col).hidden=sheet.singlesList&&key==='curve'?false:!selected.has(key);
    let col=sheet.getRow(2).cellCount+1;
    if (name !== 'SUELTOS' && ['base','brand','license'].some(key=>selected.has(key))) {
      for(let c=19;c<col;c++) sheet.getColumn(c).hidden=true;
    }
    for(const [key,label,field] of [['base','PRECIO BASE','PRICE_BASE'],['brand','MARCA','MARCA'],['license','LICENCIA','LICENCIA']]) {
      if(!selected.has(key)) continue;
      const c=col++; sheet.getColumn(c).width=key==='base'?19:22;
      const header=sheet.getCell(2,c);header.style=structuredClone(sheet.getCell(2,map.model).style);header.value=label;
      for(const [i,row] of products[name].entries()) {
        const start=row.EXCEL_IMAGE_ROW || i+3, span=row.EXCEL_IMAGE_SPAN || 1;
        for(let offset=0;offset<span;offset++) {
          const cell=sheet.getCell(start+offset,c);cell.style=structuredClone(sheet.getCell(start+offset,map.model).style);
          cell.protection={locked:true};
          cell.value=key==='base' ? (row.EXCEL_BASE_PRICE ?? row.PRICE_BASE ?? Number(row.P_BAS||0)/Number(row.PARES||1)) : (row[field]||'');
          if(key==='base') cell.numFmt='$#,##0.00';
        }
      }
    }
    if(['base','brand','license'].some(key=>selected.has(key))) {
      sheet.unMergeCells('B1');sheet.mergeCells(1,2,1,col-1);
      sheet.pageSetup.printArea='B1:'+sheet.getColumn(col-1).letter+Math.max(3,sheet.rowCount);
    }
  }
}
module.exports={KEYS,DEFAULTS,normalizeColumns,applyColumns};
