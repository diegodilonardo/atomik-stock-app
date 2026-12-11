(() => {
 const $=s=>document.querySelector(s),company=new URLSearchParams(location.search).get('company');
 const headers=company?{'X-Company-ID':company}:{};
 $('#back').href='/'+(company?'?company='+encodeURIComponent(company):'');
 let token=null,valid=false,busy=false,reviewRows=[];
 const normalize=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 function renderRows(){
   const state=$('#reviewState').value,issue=$('#reviewIssue').value,words=normalize($('#reviewSearch').value).split(/\s+/).filter(Boolean);
   const rows=reviewRows.filter(row=>{
     const issues=row.issues||[];
     if(state==='issues'&&!issues.length||state==='ok'&&issues.length)return false;
     if(issue&&!issues.includes(issue))return false;
     const text=normalize([row.code,row.model,row.color,row.size,row.ean].join(' '));
     return words.every(word=>text.includes(word));
   });
   $('#reviewCount').textContent=`Mostrando ${rows.length} de ${reviewRows.length} productos · ${reviewRows.filter(row=>row.issues.length).length} con observaciones en total.`;
   $('#rows').replaceChildren(...rows.map(row=>{
     const tr=document.createElement('tr');
     for(const value of [row.code,row.model,row.color,row.size,row.ean,row.cost,row.publicPrice,row.issues.join('; ')||'Datos disponibles']){
       const td=document.createElement('td');td.textContent=value??'Pendiente';tr.append(td);
     }
     if(row.issues.length){tr.lastChild.style.color='#9a5700';tr.lastChild.style.fontWeight='600';}
     return tr;
   }));
   if(!rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=8;td.textContent='No hay productos que coincidan con los filtros.';tr.append(td);$('#rows').append(tr);}
 }
 for(const id of ['reviewState','reviewIssue'])$('#'+id).addEventListener('change',renderRows);
 $('#reviewSearch').addEventListener('input',renderRows);
 $('#clearReviewFilters').addEventListener('click',()=>{$('#reviewState').value='all';$('#reviewIssue').value='';$('#reviewSearch').value='';renderRows();});
 async function request(url,options={}){const res=await fetch('/api/meli'+url,{...options,headers:{...headers,...options.headers}});if(!res.ok){let e;try{e=await res.json();}catch{}throw new Error(e?.error||'No se pudo procesar la solicitud.');}return res;}
 function controls(){ $('#preview').disabled=busy;$('#download').disabled=busy||!valid||!$('#ack').checked;for(const id of ['order','template','list'])$('#'+id).disabled=busy; }
 function reset(){token=null;valid=false;$('#review').classList.add('hidden');$('#ack').checked=false;controls();}
 for(const id of ['order','template','list'])$('#'+id).addEventListener('change',reset);
 $('#ack').addEventListener('change',controls);
 $('#preview').addEventListener('click',async()=>{
   reset();const order=$('#order').files[0],template=$('#template').files[0];
   if(!order||!template){$('#status').textContent='Elegí el pedido y la plantilla.';return;}
   if(order.size>80*1024*1024||template.size>10*1024*1024){$('#status').textContent='Los archivos superan el tamaño permitido.';return;}
   busy=true;controls();$('#status').textContent='Leyendo pedido y fuentes del FTP…';
   try{
    const data=await(await request('/preview?list='+encodeURIComponent($('#list').value.trim()),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:order})).json();token=data.token;
    $('#totals').textContent=`${data.rows.length} productos sueltos únicos. Control del desarme: ${data.totalPairs} pares (no se exportan las cantidades).`;
    $('#errors').replaceChildren(...data.errors.map(error=>{const li=document.createElement('li');li.textContent=error;return li;}));
    reviewRows=data.rows;
    $('#reviewState').value='all';$('#reviewSearch').value='';
    const first=document.createElement('option');first.value='';first.textContent='Todas las observaciones';
    $('#reviewIssue').replaceChildren(first,...[...new Set(reviewRows.flatMap(row=>row.issues))].sort().map(issue=>{const option=document.createElement('option');option.value=issue;option.textContent=`${issue} (${reviewRows.filter(row=>row.issues.includes(issue)).length})`;return option;}));
    renderRows();
    $('#review').classList.remove('hidden');
    if(!data.errors.length&&data.rows.length){
      $('#status').textContent='Preparando plantilla…';await request('/'+token+'/template',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:template});valid=true;
    }
    const pending=data.rows.filter(r=>r.issues.length).length;
    $('#status').textContent=valid?`Revisión lista. ${pending} productos con datos pendientes. Los EAN o precios no resueltos quedan vacíos para completar en Excel.`:'Hay problemas de desarme o maestro que corregir antes de exportar.';
   }catch(e){$('#status').textContent=e.message;}finally{busy=false;controls();}
 });
 $('#download').addEventListener('click',async()=>{busy=true;controls();try{const response=await request('/'+token+'/download');const url=URL.createObjectURL(await response.blob()),a=document.createElement('a');a.href=url;a.download='Oferta-Mercado-Libre.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}catch(e){$('#status').textContent=e.message;}finally{busy=false;controls();}});
})();
