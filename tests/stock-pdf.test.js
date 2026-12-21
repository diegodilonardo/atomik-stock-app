const test=require('node:test');
const assert=require('node:assert/strict');
const {buildStockPdf,reportLines}=require('../src/services/stock-pdf');
const company={ID_EMPRESA:3,NOMBRE:'GYD'};
const row={ID_EMPRESA:3,DET_LINEA:'CASUAL',NIVEL:900,MODC:'100',DMODC:'WKC',COLORC:'01',TALLC:'38',STOCK:2,PRECIO:100,PARES:1};
test('cada línea empieza en página nueva y ordena sus modelos y colores',async()=>{
  const rows=[{...row,DMODC:'WKC10'},{...row,DET_LINEA:'SPORT'},
    {...row,DMODC:'WKC2',DCOLORC:'ROJO'},{...row,DMODC:'WKC2',DCOLORC:'AZUL'}];
  assert.deepEqual(reportLines(rows).get('CASUAL').map(({r})=>[r.DMODC,r.DCOLORC]),
    [['WKC2','AZUL'],['WKC2','ROJO'],['WKC10',undefined]]);
  const pdf=await buildStockPdf(company,rows,'WAKE',['model','wholesale'],'line');
  assert.equal(pdf.toString('latin1').match(/\/Type \/Page\b/g).length,2);
});
test('agrupa talles y depósitos, preserva precios y calcula módulos completos',()=>{
  const items=reportLines([row,{...row,TALLC:'39'},{...row,DEPOSITO:8},{...row,PRECIO:150},
    {...row,NIVEL:950,PARES:12,PRECIO:1200},{...row,DET_LINEA:'OTRA'}]);
  assert.equal(items.size,2);
  const [single,other,module]=items.get('CASUAL');
  assert.equal(single.sizes.get('38'),4);
  assert.equal(single.stock,6);
  assert.equal(other.amount,300);
  assert.equal(module.amount,2400);
  assert.equal(module.pairs,24);
});
test('PDF de grilla con stock oculto, aislamiento y control de grillas vacías',async()=>{
  const buffer=await buildStockPdf(company,[row],'WAKE',['model','hideStockSingles']);
  assert.equal(buffer.subarray(0,5).toString(),'%PDF-');
  await assert.rejects(buildStockPdf(company,[{...row,ID_EMPRESA:2}],'WAKE'),/Empresa/);
  await assert.rejects(buildStockPdf(company,[],'WAKE'),{status:400});
});
test('agrupación opcional por grilla y envío conjunto sin SMTP real',async t=>{
  const {files,generate}=require('../src/services/grid-files');
  const {sendGridEmail,buildGridDraft}=require('../src/services/grid-email');
  const fs=require('node:fs/promises'),path=require('node:path');
  const dir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'grilla-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const grid={NAME:'WAKE',EXPORT_PATH:path.join(dir,'wake.xlsx'),rules:{excelColumns:['model']},
    EXPORT_STATUS:'SUCCESS',EMAIL_RECIPIENTS:'test@example.com'};
  assert.deepEqual(files(grid),[grid.EXPORT_PATH]);
  assert.throws(()=>files({...grid,EXPORT_FORMAT:'otro'}));
  const rows=[row,{...row,DET_LINEA:'OTRA',DGRUPO:'A',DSUBGRUPO:'B',LICENCIA:'C'}];
  for(const key of ['none','line','group','subgroup','license']){
    const pdf=await buildStockPdf(company,rows,'WAKE',['model'],key);
    assert.equal(pdf.toString('latin1').match(/\/Type \/Page\b/g).length,key==='none'?1:2);
  }
  grid.EXPORT_FORMAT='pdf';
  await generate(company,grid,rows,new Date('2026-12-18T01:00:00Z'));
  assert.deepEqual(await fs.readdir(dir),['wake - 2026-12-17 22-00-00.pdf']);
  await assert.rejects(generate(company,grid,rows,new Date('2026-12-18T01:00:00Z')),{code:'EEXIST'});
  grid.EXPORT_FORMAT='both';
  await generate({...company,SOURCE_FILE:'test'},grid,rows,new Date('2026-12-18T01:17:04Z'));
  grid.EXPORT_FINISHED_AT=new Date('2026-12-18T01:19:00Z');
  const draft=await buildGridDraft(company,grid);
  assert.match(draft.toString(),/wake - 2026-12-17 22-17-04\.pdf/);
  assert.equal(draft.toString().match(/Content-Disposition: attachment/g).length,2);
  let sent;
  await sendGridEmail(company,grid,{SMTP_HOST:'example.com',SMTP_FROM:'a@example.com'},()=>({
    sendMail:async m=>{sent=m;return {};},close(){}
  }));
  assert.deepEqual(sent.attachments.map(a=>a.filename),['wake - 2026-12-17 22-17-04.xlsx','wake - 2026-12-17 22-17-04.pdf']);
  assert.equal(sent.attachments[0].path,path.join(dir,'wake - 2026-12-17 22-17-04.xlsx'));
  for(const [choice,extension] of [['pdf','pdf'],['excel','xlsx']]){
    const selected={...grid,EMAIL_FORMAT:choice};
    const mail=require('../src/services/grid-email').content(company,selected);
    assert.deepEqual(mail.attachments.map(a=>a.filename),['wake - 2026-12-17 22-17-04.'+extension]);
    const singleDraft=await buildGridDraft(company,selected);
    assert.equal(singleDraft.toString().match(/Content-Disposition: attachment/g).length,1);
    assert.ok(singleDraft.toString().includes(mail.attachments[0].filename));
  }
  assert.throws(()=>require('../src/services/grid-files').emailFormat('pdf','both'),{status:400});
  await generate({...company,SOURCE_FILE:'test'},grid,rows,new Date('2026-12-18T02:00:00Z'));
  const manualFiles=await fs.readdir(dir);
  for(let run=0;run<2;run++){
    await generate({...company,SOURCE_FILE:'test'},grid,rows,null);
    assert.equal(grid.EXPORT_FILE_AT,null);
    assert.deepEqual(require('../src/services/grid-email').content(company,grid).attachments.map(a=>a.filename),['wake.xlsx','wake.pdf']);
    for(const target of files(grid))assert.ok((await fs.stat(target)).size>100);
  }
  assert.deepEqual((await fs.readdir(dir)).sort(),[...manualFiles,'wake.pdf','wake.xlsx'].sort());
  assert.deepEqual(manualFiles.sort(),['wake - 2026-12-17 22-00-00.pdf','wake - 2026-12-17 22-17-04.pdf','wake - 2026-12-17 22-17-04.xlsx','wake - 2026-12-17 23-00-00.pdf','wake - 2026-12-17 23-00-00.xlsx']);
});
test('detalle del módulo ordena talles y conserva los pares de cada uno',()=>{
  const {moduleSizes}=require('../src/services/stock-pdf');
  assert.deepEqual(moduleSizes({T40:2,T35:1,T36:1,T37:3,T38:3,T39:2,T41:0,TALLC:'FG'}),
    [['35',1],['36',1],['37',3],['38',3],['39',2],['40',2]]);
});
test('fotos del PDF mantienen tamaño y proporción con distintos márgenes',async()=>{
  const sharp=require('sharp');
  const {normalizePdfPhoto}=require('../src/services/stock-pdf');
  for(const margin of [10,100]){
    const input=await sharp({create:{width:200,height:100,channels:3,background:'black'}})
      .extend({top:margin,bottom:margin,left:margin,right:margin,background:'white'}).png().toBuffer();
    const image=sharp(await normalizePdfPhoto(input));
    const {width,height}=await image.metadata();
    assert.deepEqual([width,height],[234,168]);
    const pixels=await image.greyscale().raw().toBuffer();
    assert.equal([...pixels.subarray(84*width,85*width)].filter(v=>v<128).length,222);
    assert.equal([...pixels].filter((v,i)=>i%width===117&&v<128).length,111);
  }
});

test('el PDF respeta la paleta guardada y mantiene el estilo anterior por defecto',async()=>{
  const {normalizeRules}=require('../src/services/stock-rules');
  const {pdfPalette}=require('../src/services/pdf-palettes');
  assert.deepEqual(pdfPalette(),pdfPalette('classic'));
  assert.throws(()=>normalizeRules({pdfPalette:'constructor'},true),{status:400});
  for(const key of ['classic','mono','forest','wine','montagne','47street']){
    const rules=normalizeRules({pdfPalette:key},true);
    assert.equal(rules.pdfPalette,key);
    const pdf=await buildStockPdf(company,[{...row,ACTIONED_SINGLE:true}], 'Stock',['model'],'none',rules.pdfPalette);
    assert.equal(pdf.subarray(0,4).toString(),'%PDF');
  }
  for(const hex of Object.values(pdfPalette('mono')))assert.equal(new Set(hex.slice(1).match(/../g)).size,1);
});

for(const palette of ['mono','montagne','47street'])test('PDF '+palette+' combina módulos y sueltos normales y accionados',async()=>{
  const rows=[900,900,950,950].map((NIVEL,i)=>({...row,NIVEL,DMODC:'Modelo '+i,
    ACTIONED_SINGLE:i===1,WEB_CLASSIFICATION:i===3?'ACCIONADO':'MODULOS'}));
  const file=await buildStockPdf(company,rows,palette,['model'],'line',palette);
  assert.equal(file.subarray(0,4).toString(),'%PDF');
});

test('visibilidad de stock independiente para PDF y compatible con grillas anteriores',async()=>{
  const {normalizeRules}=require('../src/services/stock-rules');
  const {inflateSync}=require('node:zlib');
  async function showsStock(excelColumns,pdfHiddenStock){
    const rules=normalizeRules({excelColumns,pdfHiddenStock},true);
    const pdf=await buildStockPdf(company,[row],'Stock',rules.excelColumns,'none','classic','',rules.pdfHiddenStock);
    const stream=pdf.toString('latin1').split('stream\n')[1].split('\nendstream')[0];
    const content=inflateSync(Buffer.from(stream,'latin1')).toString();
    const text=[...content.matchAll(/<([0-9a-f]+)>/gi)].map(match=>Buffer.from(match[1],'hex').toString()).join('');
    return text.includes('TOTAL PARES');
  }
  assert.equal(await showsStock(['hideStockSingles'],[]),true);
  assert.equal(await showsStock([],['hideStockSingles']),false);
  assert.equal(await showsStock(['hideStockSingles'],undefined),false);
  assert.throws(()=>normalizeRules({pdfHiddenStock:['otro']},true),{status:400});
});
