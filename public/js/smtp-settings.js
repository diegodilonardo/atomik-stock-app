(()=>{
 const el=id=>document.getElementById(id);let version=0,busy=false;
 el('smtpPort').addEventListener('input',()=>{
  const port=Number(el('smtpPort').value);
  if([25,587,465].includes(port))el('smtpSecure').value=String(port===465);
 });
 async function request(method,body){
  const res=await fetch('/api/smtp',{method,headers:{'Content-Type':'application/json',...(new URLSearchParams(location.search).get('company')?{'X-Company-ID':new URLSearchParams(location.search).get('company')}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const data=await res.json();if(!res.ok)throw new Error(data.error||'No se pudo guardar SMTP');return data;
 }
 function fill(v){version=v.version;for(const [id,key] of [['smtpHost','host'],['smtpPort','port'],['smtpFrom','from'],['smtpUser','user'],['smtpMaxMb','maxMb']])el(id).value=v[key];el('smtpSecure').value=String(v.secure);el('smtpPassword').value='';el('smtpPasswordHint').textContent=v.hasPassword?'Hay una contraseña guardada. Dejá vacío para conservarla.':'Todavía no hay una contraseña guardada.';}
 function close(){if(busy)return;el('smtpPassword').value='';el('smtpModal').classList.add('hidden');el('smtpButton').focus();}
 el('smtpButton').onclick=async()=>{if(busy)return;busy=true;try{const v=await request('GET');fill(v);el('smtpTitle').textContent='Correo SMTP · '+document.getElementById('companyName').textContent;el('smtpStatus').textContent='';el('smtpModal').classList.remove('hidden');el('smtpHost').focus();}catch(e){alert(e.message);}finally{busy=false;}};
 el('closeSmtp').onclick=close;
 el('smtpModal').addEventListener('click',e=>{if(e.target===el('smtpModal'))close();});
 el('smtpModal').addEventListener('keydown',e=>{if(e.key==='Escape')close();});
 el('smtpForm').onsubmit=async e=>{
  e.preventDefault();if(busy)return;busy=true;el('saveSmtp').disabled=true;el('smtpStatus').textContent='Guardando…';
  try{const v=await request('PUT',{version,host:el('smtpHost').value.trim(),port:Number(el('smtpPort').value),secure:el('smtpSecure').value==='true',from:el('smtpFrom').value.trim(),user:el('smtpUser').value.trim(),password:el('smtpPassword').value,maxMb:Number(el('smtpMaxMb').value)});fill(v);el('smtpStatus').textContent='Configuración guardada. Se usará en el próximo envío automático.';}
  catch(error){el('smtpStatus').textContent=error.message;}finally{busy=false;el('saveSmtp').disabled=false;}
 };
})();
