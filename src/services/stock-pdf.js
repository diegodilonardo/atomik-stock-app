
const path = require('node:path');
const sharp = require('sharp');
async function normalizePdfPhoto(source){
  // Tres píxeles por punto, con dos puntos de margen en cada lado.
  return sharp(source).rotate().flatten({background:'white'})
    .trim({background:'white',threshold:8,lineArt:true})
    .resize(222,156,{fit:'contain',position:'centre',background:'white'})
    .extend({top:6,bottom:6,left:6,right:6,background:'white'})
    .jpeg({quality:85}).toBuffer();
}
const { loadImageIndex, findImage } = require('./product-images');
const { compareSizes } = require('./single-stock');
function moduleSizes(row){
  return Object.entries(row)
    .filter(([key,value])=>/^T(?:\d{2}|_(?:XS|S|M|L|XL|2XL|3XL))$/.test(key)&&Number(value)>0)
    .map(([key,value])=>[key.replace(/^T_?/,''),Number(value)])
    .sort(([a],[b])=>compareSizes(a,b));
}
const { DEFAULTS } = require('./excel-columns');
const money = new Intl.NumberFormat('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2});
const quantity = new Intl.NumberFormat('es-AR',{maximumFractionDigits:4});
const compare = new Intl.Collator('es',{numeric:true}).compare;

const {groups:groupFields,options}=require('./grid-files');
function reportLines(rows,grouping='line',order) {
  options('pdf',grouping);
  const field=groupFields[grouping];
  const groups = new Map();
  for (const r of rows) {
    if (r.NIVEL===900 && r.STOCK<=0) continue;
    const kind = r.NIVEL===900?'Singles':r.WEB_CLASSIFICATION==='ACCIONADO'?'Actioned':'Modules';
    const line = field ? String(r[field[0]]||'').trim() || 'SIN '+field[1] : '';
    const key = JSON.stringify([line,r.DET_LINEA,r.DGRUPO,r.DSUBGRUPO,kind,r.ACTIONED_SINGLE,r.MARCA,r.RUBRO,r.LICENCIA,r.COD_ANIO,r.COD_TEM,
      r.MODC||r.COD_ALFA,r.COLORC,r.DMODC,r.DCOLORC,r.PRECIO,r.PARES,r.PRICE_PUBLIC,
      ...(kind==='Singles'?[]:[r.COD_ALFA,r.DTALLC])]);
    if(!groups.has(key))groups.set(key,{r,kind,line,stock:0,pairs:0,amount:0,sizes:new Map()});
    const item=groups.get(key), size=r.TALLC||r.DTALLC||'—';
    item.stock+=r.STOCK;
    item.pairs+=r.STOCK*(kind==='Singles'?1:r.PARES);
    item.amount+=r.STOCK*r.PRECIO;
    if(kind==='Singles')item.sizes.set(size,(item.sizes.get(size)||0)+r.STOCK);
  }
  const byProduct=require('./stock-order').stockOrder(order);
  const lines=new Map();
  for(const item of [...groups.values()].sort((a,b)=>compare(a.line,b.line)||byProduct(a.r,b.r))){
    if(!lines.has(item.line))lines.set(item.line,[]);
    lines.get(item.line).push(item);
  }
  return lines;
}

async function buildStockPdf(company,rows,name,columns=DEFAULTS,grouping='none',palette,order,hiddenStock=columns){
  if(rows.some(r=>r.ID_EMPRESA!==company.ID_EMPRESA))throw new Error('Empresa inválida');
  const lines=reportLines(rows,grouping,order), show=key=>columns.includes(key);
  if(!lines.size)throw Object.assign(new Error('La grilla no tiene productos para exportar.'),{status:400});
  const index=show('image')?await loadImageIndex(company.IMAGE_DIRECTORY):new Map();
  const cache=new Map(),{navy,blue,modules,singles,header,body,rule,highlight,markedInk,accent:brandAccent}=require('./pdf-palettes').pdfPalette(palette);
  const {default:PDFDocument}=await import('pdfkit');
  const doc=new PDFDocument({size:'A4',margin:0,autoFirstPage:false,info:{Title:name}});
  const chunks=[];
  const done=new Promise((resolve,reject)=>{
    doc.on('data',chunk=>chunks.push(chunk)).on('end',()=>resolve(Buffer.concat(chunks))).on('error',reject);
  });
  const stamp=new Date().toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'});
  let page=0,y=0,pairs=0,amount=0,allVisible=true;
  function text(value,x,top,w,size=9,bold=false,align='left',color=navy){
    doc.font(bold?'Helvetica-Bold':'Helvetica').fillColor(color).fontSize(size);
    const str=String(value);
    if(doc.widthOfString(str)>w)doc.fontSize(Math.max(6,size*w/doc.widthOfString(str)));
    doc.text(str,x,top,{width:w,lineBreak:false,align,ellipsis:true,height:size+3});
  }
  function newPage(){
    doc.addPage();
    text(name,20,16,555,13,true,'center');
    doc.save().moveTo(20,34).lineTo(575,34).lineWidth(1).stroke(brandAccent||blue).restore();
    text(company.NOMBRE+'   /   STOCK',20,819,175,8,true);
    text(stamp,195,819,205,8,false,'center');
    text('Página '+(++page),415,819,160,8,true,'right');
    y=40;
  }
  function band(label,value,fill=navy){
    doc.rect(20,y,555,21).fill(fill);
    text(label,28,y+6,355,10,true,'left','white');
    text(value,389,y+6,178,10,true,'right','white');
    y+=24;
  }
  function photo(r){
    const file=findImage(r,index,company);
    if(!file)return null;
    if(!cache.has(file)){
      cache.set(file,normalizePdfPhoto(path.join(company.IMAGE_DIRECTORY,file))
        .then(jpg=>doc.openImage(jpg)).catch(()=>null));
    }
    return cache.get(file);
  }
  let pageLine=0;
  for(const [line,items] of lines){
    pageLine++;
    let subtotal=0,visible=true;
    for(const [i,item] of items.entries()){
      // Read a small batch in parallel to avoid one network round trip per photo.
      if(show('image') && i%6===0)await Promise.all(items.slice(i,i+6).map(entry=>photo(entry.r)));
      const {r,kind,stock,sizes}=item;
      const single=kind==='Singles', stockVisible=!hiddenStock.includes('hideStock'+kind);
      const labels=[...sizes.keys()].sort(compareSizes);
      const breakdown=!single&&show('pairs')?moduleSizes(r):[];
      const blocks=single?Math.ceil(labels.length/12):Math.ceil(breakdown.length/7);
      const height=76+Math.max(0,blocks-1)*24;
      const lastItem=i===items.length-1;
      const subtotalHeight=line&&lastItem&&visible&&stockVisible&&show('wholesale')?24:0;
      const totalHeight=lastItem&&pageLine===lines.size&&allVisible&&visible&&stockVisible
        ? (show('wholesale')?48:24) : 0;
      if(i===0||y+height+subtotalHeight+totalHeight>808){
        newPage();
        if(line)band(groupFields[grouping][1]+' · '+line+(i?' · continuación':''),'');
      }
      const mono=palette==='mono';
      const branded=mono||palette==='montagne'||palette==='47street';
      const marked=single?r.ACTIONED_SINGLE:branded&&kind==='Actioned';
      if(marked)doc.rect(20,y,555,height-2).fill(highlight);
      if(show('image')){
        const image=await photo(r);
        if(image)doc.image(image,22,y+9,{width:78,height:56});
        else text('Sin foto',22,y+26,78,8,false,'center');
      }
      const x=show('image')?108:24;
      const codes=[r.COD_ANIO,r.MODC,r.COLORC].join('');
      const season=[r.COD_ANIO,r.COD_TEM,r.MODC,r.COLORC].join('');
      const title=[show('model')&&r.DMODC,show('color')&&r.DCOLORC,show('brand')&&r.MARCA].filter(Boolean);
      const badge=single?'SUELTOS':'MÓDULOS';
      const accent=marked&&(!branded||mono)?markedInk:single?singles:modules;
      const outlined=mono&&single;
      if(outlined){
        doc.save().roundedRect(x,y+3,65,15,3).lineWidth(1).fillAndStroke('#ffffff','#000000').restore();
      }else doc.roundedRect(x,y+3,65,15,3).fill(accent);
      if(branded&&marked){
        doc.rect(20,y,2,height-2).fill(brandAccent||markedInk);
        doc.rect(x+72,y+3,72,15).fill(mono?'#343434':markedInk);
        text('ACCIONADO',x+72,y+7,72,8,true,'center','#ffffff');
      }
      text(badge,x,y+6.5,65,9,true,'center',outlined?'#000000':'#ffffff');
      const titleX=x+(branded&&marked?151:72);
      text(title.join('   ·   '),titleX,y+6,565-titleX,11,true);
      text([...new Set([codes,season])].filter(Boolean).join('   /   '),x,y+21,560-x,8,false,'left',blue);
      const range=breakdown.length>1 ? ` (${breakdown[0][0]} al ${breakdown.at(-1)[0]})` : '';
      const heading=[!branded&&kind==='Actioned'&&'ACCIONADO',show('curve')&&r.TALLC&&r.TALLC+range,
        show('pairs')&&r.PARES&&r.PARES+' pares'].filter(Boolean);
      const detail=(marked&&!branded?'ACCIONADO · ':'')+(stockVisible?'Stock por talle':'Talles');
      text(single?detail:heading.join('  ·  '),x,y+33,195,8,true,'left',accent);
      if(single){
        labels.forEach((label,j)=>{
          const top=y+35+24*Math.floor(j/12),left=x+(j%12)*20;
          text(label,left,top+10,19,8,true,'center',blue);
          if(stockVisible)text(quantity.format(sizes.get(label)),left,top+20,19,8,false,'center');
        });
      }else if(breakdown.length){
        for(let j=0;j<breakdown.length;j+=7){
          const cells=breakdown.slice(j,j+7),top=y+44+24*(j/7);
          const width=34+cells.length*23;
          doc.rect(x,top,width,11).fill(header);
          doc.rect(x,top+11,width,11).fill(body);
          text('Talle',x+4,top+2,29,7,true,'left',blue);
          text('Pares',x+4,top+13,29,7,true);
          cells.forEach(([size,count],i)=>{
            const left=x+34+i*23;
            text(size,left,top+2,23,7,true,'center',blue);
            text(quantity.format(count),left,top+13,23,8,true,'center');
          });
        }
      }else if(show('curve')){
        text(r.DTALLC||'',x,y+51,305-x,8);
      }
      const values=[];
      if(stockVisible)values.push([single?'Pares':'Módulos',quantity.format(stock)]);
      if(show('wholesale')){
        values.push(['$/par',money.format(r.PRICE_WHOLESALE??r.PRECIO/(r.PARES||1))]);
        if(!single)values.push(['$/módulo',money.format(r.PRECIO)]);
      }
      if(show('public'))values.push(['Público/par',money.format(r.PRICE_PUBLIC)]);
      if(stockVisible&&show('wholesale'))values.push(['Total $',money.format(item.amount)]);
      let right=573;
      for(const [label,value] of values.reverse()){
        const width=label==='Total $'?65:label==='Módulos'||label==='Pares'?36:54;
        right-=width;
        text(label,right,y+35,width-2,7,true,'right',blue);
        text(value,right,y+50,width-2,8,true,'right');
      }
      y+=height;
      doc.moveTo(20,y-2).lineTo(575,y-2).lineWidth(.6).stroke(rule);
      subtotal+=item.amount; pairs+=item.pairs; visible&&=stockVisible;
    }
    if(line&&visible&&show('wholesale'))band('TOTAL '+line,'$ '+money.format(subtotal),blue);
    amount+=subtotal; allVisible&&=visible;
  }
  if(allVisible){
    if(y+48>808)newPage();
    if(show('wholesale'))band('TOTAL FINAL','$ '+money.format(amount));
    band('TOTAL PARES',quantity.format(pairs));
  }
  doc.end();
  return done;
}
module.exports={reportLines,buildStockPdf,moduleSizes,normalizePdfPhoto};
