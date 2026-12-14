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
     const text=normalize([row.code,row.model,row.color,row.size,row.gender,row.guide,row.ean].join(' '));
     return words.every(word=>text.includes(word));
   });
   $('#reviewCount').textContent=`Mostrando ${rows.length} de ${reviewRows.length} productos · ${reviewRows.filter(row=>row.issues.length).length} con observaciones en total.`;
   $('#rows').replaceChildren(...rows.map(row=>{
     const tr=document.createElement('tr');
     for(const value of [row.code,row.model,row.color,row.size,row.gender||'Pendiente',row.guide||'Pendiente',row.ean,row.cost,row.publicPrice,row.issues.join('; ')||'Datos disponibles']){
       const td=document.createElement('td');td.textContent=value??'Pendiente';tr.append(td);
     }
     if(row.issues.length){tr.lastChild.style.color='#9a5700';tr.lastChild.style.fontWeight='600';}
     return tr;
   }));
   if(!rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=10;td.textContent='No hay productos que coincidan con los filtros.';tr.append(td);$('#rows').append(tr);}
 }
 for(const id of ['reviewState','reviewIssue'])$('#'+id).addEventListener('change',renderRows);
 $('#reviewSearch').addEventListener('input',renderRows);
 $('#clearReviewFilters').addEventListener('click',()=>{$('#reviewState').value='all';$('#reviewIssue').value='';$('#reviewSearch').value='';renderRows();});
 async function request(url,options={}){const res=await fetch('/api/meli'+url,{...options,headers:{...headers,...options.headers}});if(!res.ok){let e;try{e=await res.json();}catch{}throw new Error(e?.error||'No se pudo procesar la solicitud.');}return res;}
 let historyPage=1,historyRequest=0;
 const actions={RESTORED:'Revisión recuperada',REVIEW:'Pedido revisado',BLOCKED:'Revisión bloqueada',GENERATED:'Excel generado',DELIVERED:'Excel enviado al navegador',ERROR:'Error'};
 async function showHistory(page=1){
   if(!$('#meliHistory').open)return;
   const id=++historyRequest;
   $('#historyStatus').textContent='Consultando movimientos…';
   try{
     const data=await(await request('/history?page='+page,{cache:'no-store'})).json();
     if(id!==historyRequest)return;
     historyPage=page;
     $('#historyRows').replaceChildren(...data.rows.map(row=>{
       const tr=document.createElement('tr');
       const date=new Date(row.CREATED_AT).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'});
       for(const value of [date,row.ID_OPERATION.slice(0,8),row.USERNAME,actions[row.ACTION_NAME]||row.ACTION_NAME,
         row.ORDER_FILE,row.TEMPLATE_FILE,row.PRICE_LIST||'General',row.PRODUCTS,row.PAIRS,row.PENDING,row.DETAIL]){
         const td=document.createElement('td');td.textContent=value==null||value===''?'—':value;tr.append(td);
       }
       tr.cells[1].title=row.ID_OPERATION;
       tr.lastChild.style.cssText='white-space:normal;min-width:180px;overflow-wrap:anywhere';
       const action=tr.insertCell(2);
       if(row.CAN_RESTORE){
         const button=document.createElement('button');
         button.type='button';button.className='secondary';button.textContent='Recuperar';
         button.onclick=()=>restore(row.ID_OPERATION);action.append(button);
       }else action.textContent='Solo registro';
       return tr;
     }));
     $('#historyStatus').textContent=data.rows.length?'':'Todavía no hay movimientos registrados.';
     $('#historyPage').textContent='Página '+page;
     $('#historyPrev').disabled=page===1;$('#historyNext').disabled=!data.more;
   }catch(e){if(id===historyRequest)$('#historyStatus').textContent=e.message;}
 }
 $('#meliHistory').addEventListener('toggle',()=>showHistory());
 $('#historyRefresh').onclick=()=>showHistory();
 $('#historyPrev').onclick=()=>showHistory(historyPage-1);
 $('#historyNext').onclick=()=>showHistory(historyPage+1);
 let dirty=false,saving=false;
 function controls(){ $('#preview').disabled=busy||dirty||saving;$('#download').disabled=busy||!valid||!$('#ack').checked;for(const id of ['order','template','list'])$('#'+id).disabled=busy;for(const field of $('#settingsForm').elements)field.disabled=busy||saving||!editable; }
 let editable=false;
 async function loadSettings(){
   const data=await (await request('/settings')).json();
   editable=data.editable;
   for(const [key,label,initial,options] of data.fields){
     const container=document.createElement('label'),input=document.createElement(options?'select':'input');
     if(options)for(const option of options)input.add(new Option(option,option));
     if(typeof initial==='number'){input.type='number';input.step=key.startsWith('BUYING_TERMS')?'1':'any';input.min=key.startsWith('BUYING_TERMS')?'1':'0';}
     if(key==='TECH-DESCRIPTION'){container.style.gridColumn='1 / -1';input.maxLength=1000;}
     input.required=true;input.name=key;input.value=data.values[key];container.append(label,input);$('#settingsFields').append(container);
   }
   for(const [gender,id] of Object.entries(data.values.guides)){
     const label=document.createElement('label'),input=document.createElement('input');
     input.dataset.gender=gender;input.maxLength=80;input.value=id;input.placeholder='ID de guía';
     label.append(gender,input);$('#guideFields').append(label);
   }
   $('#saveSettings').hidden=!editable;
   if(!editable)$('#settingsStatus').textContent='Solo los administradores pueden modificar estos valores.';
   controls();
 }
 $('#settingsForm').addEventListener('input',()=>{
   dirty=true;reset();$('#settingsStatus').textContent='Cambios sin guardar.';
   $('#status').textContent='Guardá la configuración antes de revisar la oferta.';
 });
 $('#settingsForm').addEventListener('submit',async event=>{
   event.preventDefault();if(!editable||busy||saving)return;
   const values={guides:{}};
   for(const field of document.querySelectorAll('#guideFields input'))values.guides[field.dataset.gender]=field.value.trim();
   for(const field of $('#settingsForm').elements)if(field.name)values[field.name]=field.type==='number'?field.valueAsNumber:field.value;
   saving=true;controls();
   try{
     await request('/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({values})});
     dirty=false;reset();$('#settingsStatus').textContent='Configuración guardada para ATOMIK.';
     $('#status').textContent='Presioná Revisar productos para aplicar los valores guardados.';
   }catch(e){$('#settingsStatus').textContent=e.message;}finally{saving=false;controls();}
 });
 loadSettings().catch(e=>{$('#offerSettings').open=true;$('#settingsStatus').textContent=e.message;});
 function reset(){token=null;valid=false;$('#review').classList.add('hidden');$('#ack').checked=false;controls();}
 for(const id of ['order','template','list'])$('#'+id).addEventListener('change',reset);
 $('#ack').addEventListener('change',controls);
 function showReview(data){
    $('#snapshotInfo').textContent='';
    token=data.token;
    $('#totals').textContent=`${data.rows.length} productos sueltos únicos. Control del desarme: ${data.totalPairs} pares (no se exportan las cantidades).`;
    $('#errors').replaceChildren(...data.errors.map(error=>{const li=document.createElement('li');li.textContent=error;return li;}));
    reviewRows=data.rows;
    $('#reviewState').value='all';$('#reviewSearch').value='';
    const first=document.createElement('option');first.value='';first.textContent='Todas las observaciones';
    $('#reviewIssue').replaceChildren(first,...[...new Set(reviewRows.flatMap(row=>row.issues))].sort().map(issue=>{const option=document.createElement('option');option.value=issue;option.textContent=`${issue} (${reviewRows.filter(row=>row.issues.includes(issue)).length})`;return option;}));
    renderRows();
    $('#review').classList.remove('hidden');

 }
 async function restore(id){
   if(busy||saving||dirty){$('#historyStatus').textContent='Esperá a que termine la operación y guardá los cambios pendientes.';return;}
   busy=true;controls();$('#historyStatus').textContent='Recuperando revisión…';
   try{
     const data=await(await request('/history/'+id+'/restore',{method:'POST'})).json();
     reset();$('#order').value='';$('#template').value='';$('#list').value=data.list;
     showReview(data);valid=data.ready;
     const date=new Date(data.date).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'});
     $('#snapshotInfo').textContent=[data.order,date,'Lista '+(data.list||'general'),'Datos originales sin actualizar precios ni configuración.',
       valid?'Podés volver a descargar el Excel original.':'Esta revisión no tiene un Excel guardado.'].join(' · ');
     $('#status').textContent='';$('#meliHistory').open=false;$('#review').scrollIntoView({block:'start'});
   }catch(e){$('#historyStatus').textContent=e.message;}finally{busy=false;controls();}
 }
 $('#preview').addEventListener('click',async()=>{
   reset();const order=$('#order').files[0],template=$('#template').files[0];
   if(!order||!template){$('#status').textContent='Elegí el pedido y la plantilla.';return;}
   if(order.size>80*1024*1024||template.size>10*1024*1024){$('#status').textContent='Los archivos superan el tamaño permitido.';return;}
   busy=true;controls();$('#status').textContent='Leyendo pedido y fuentes del FTP…';
   try{
    const data=await(await request('/preview?list='+encodeURIComponent($('#list').value.trim()),{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Order-File':encodeURIComponent(order.name),'X-Template-File':encodeURIComponent(template.name)},body:order})).json();showReview(data);
    let saved=data.saved;
    if(!data.errors.length&&data.rows.length){
      $('#status').textContent='Preparando plantilla…';const result=await request('/'+token+'/template',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:template});valid=true;saved=(await result.json()).saved;
    }
    const pending=data.rows.filter(r=>r.issues.length).length;
    $('#status').textContent=valid?`Revisión lista. ${pending} productos con datos pendientes. Los EAN o precios no resueltos quedan vacíos para completar en Excel.`:'Hay problemas de desarme o maestro que corregir antes de exportar.';
    if(!saved)$('#snapshotInfo').textContent='No se pudo guardar la operación completa en el historial.';
   }catch(e){$('#status').textContent=e.message;}finally{busy=false;controls();showHistory();}
 });
 $('#download').addEventListener('click',async()=>{busy=true;controls();try{const response=await request('/'+token+'/download');const url=URL.createObjectURL(await response.blob()),a=document.createElement('a');a.href=url;a.download='Oferta-Mercado-Libre.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}catch(e){$('#status').textContent=e.message;}finally{busy=false;controls();showHistory();}});
})();
