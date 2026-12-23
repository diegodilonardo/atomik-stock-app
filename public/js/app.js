const state = { user: null, type: '', page: 1, pageSize: 50, total: 0, searchTimer: null };

const viewCompanyId = typeof location === 'undefined' ? '' : new URLSearchParams(location.search).get('company') || '';

const selectedProducts = new Set();

let selectionScope = '';

const $ = (selector) => document.querySelector(selector);

const $$ = (selector) => [...document.querySelectorAll(selector)];

const pickers = {

  brand: new MultiSelect($('#brandFilter'), 'Marca', 'Todas las marcas'),

  license: new MultiSelect($('#licenseFilter'), 'Licencia', 'Todas las licencias'),

  rubro: new MultiSelect($('#rubroFilter'), 'Rubro', 'Todos los rubros'),

  year: new MultiSelect($('#yearFilter'), 'Año', 'Todos los años'),

  season: new MultiSelect($('#seasonFilter'), 'Temporada', 'Todas las temporadas'),

  level: new MultiSelect($('#levelFilter'), 'Tipo producto', 'Todos los tipos de producto')

};

pickers.level.setOptions(['950', '900']);

let selectedGrid = null;
let savingSchedule=false;
const excludedCodes=new Set();
let stockTabs=[];
function canExclude(){
  return canGrid('create') || (selectedGrid && selectedGrid.canManage!==false && canGrid('edit'));
}
function exclusionRequest(){
  return excludedCodes.size ? {method:'POST',body:JSON.stringify({excludedCodes:[...excludedCodes]})} : {};
}
function excludeButton(codes,label='Excluir'){
  if(!canExclude())return '';
  return '<button type="button" class="secondary exclude-product" data-exclude="'+escapeHtml(JSON.stringify([...new Set(codes)]))+'">'+label+'</button>';
}
function refreshExclusions(){
  selectedProducts.clear();
  loadStock().catch(e=>toast(e.message,true));
}
$('#stockRows').addEventListener('click',event=>{
  const button=event.target.closest('[data-exclude]');
  if(!button||!canExclude())return;
  for(const code of JSON.parse(button.dataset.exclude))excludedCodes.add(code);
  refreshExclusions();
});
$('#excludedList').addEventListener('click',event=>{
  const button=event.target.closest('[data-restore]');
  if(!button||!canExclude())return;
  excludedCodes.delete(button.dataset.restore);
  refreshExclusions();
});
$('#excludeSelected').addEventListener('click',()=>{
  if(!canExclude())return;
  for(const code of selectedProducts)excludedCodes.add(code);
  refreshExclusions();
});
$('#restoreExcluded').addEventListener('click',()=>{
  if(!canExclude())return;
  excludedCodes.clear();
  refreshExclusions();
});
function renderExclusions(){
  $('#excludedPanel').classList.toggle('hidden',!excludedCodes.size||!canExclude());
  $('#excludedCount').textContent=excludedCodes.size;
  $('#excludedList').innerHTML=[...excludedCodes].map(code=>'<button type="button" class="secondary" data-restore="'+escapeHtml(code)+'">+ '+escapeHtml(code)+'</button>').join('');
}

let selectedExcelColumns;
let pdfHiddenStock=[];
function pdfVisibility(rules){
  return [...(rules.pdfHiddenStock ?? (rules.excelColumns||[]).filter(key=>Object.hasOwn(stockSheetOptions,key)))].sort();
}
$('#pdfStockSheets').addEventListener('change',()=>{
  pdfHiddenStock=$$('#pdfStockSheets input:not(:checked)').map(input=>input.dataset.pdfStock).sort();
  renderGridState();
});

const excelColumnOptions = { image:'Imagen', year:'Año', model:'Modelo', color:'Color', curve:'Curva (módulos)', pairs:'Pares por talle (módulos)', sex:'Sexo', age:'Edad', discipline:'Disciplina', wholesale:'Precio mayorista', public:'Precio público', base:'Precio base', brand:'Marca', license:'Licencia' };

const stockSheetOptions={hideStockModules:'MÓDULOS REGULARES',hideStockActioned:'MÓDULOS ACCIONADOS',hideStockSingles:'SUELTOS'};
const defaultExcelColumns = Object.keys(excelColumnOptions).filter(key => !['base','brand','license'].includes(key));

function renderExcelColumns() {

  const selected = selectedExcelColumns || defaultExcelColumns;
  $('#singlesExcelFormat').value=selected.includes('singlesList')?'list':'grouped';
  $('#excelStockSheets').innerHTML=Object.entries(stockSheetOptions).map(([key,label])=>`<label><input type="checkbox" data-stock-sheet="${key}" ${selected.includes(key)?'':'checked'}> Mostrar stock en ${label}</label>`).join('');

  $('#excelColumns').innerHTML = Object.entries(excelColumnOptions).map(([key,label]) => `<label><input type="checkbox" data-column="${key}" ${selected.includes(key) ? 'checked' : ''}> ${label}</label>`).join('');

}

const orderFields = {model:'Modelo',color:'Color',curve:'Curva / talle',year:'Año',season:'Temporada',
  brand:'Marca',license:'Licencia',rubro:'Rubro',line:'Línea',group:'Grupo',subgroup:'Subgrupo',
  wholesale:'Precio mayorista',public:'Precio público'};
const priorities = [1,2,3];
$('#stockOrderControls').innerHTML = priorities.map(i =>
  '<div><label>Prioridad '+i+'<select id="sortField'+i+'"><option value="">Sin elegir</option>'+
  Object.entries(orderFields).map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join('')+
  '</select></label><select aria-label="Dirección de la prioridad '+i+'" id="sortDir'+i+'">'+
  '<option value="">Ascendente ↑</option><option value="-">Descendente ↓</option></select></div>'
).join('');
let modelSequence=[], modelRows=[], modelRequest=0, modelScope='';
function readStockOrder(){
  const criteria=readCriteria(), enabled=Boolean($('#manualStockEnabled').checked);
  return modelSequence.length || enabled ? {criteria,models:modelSequence,enabled} : criteria;
}
function showModels(index=0){
  const list=$('#stockModels');
  list.innerHTML=modelRows.map(({model,brand},i)=>
    '<option>'+(i+1)+'. '+escapeHtml(model)+' · '+escapeHtml(brand)+'</option>').join('');
  list.selectedIndex=index;
  $('#stockModelStatus').textContent=modelRows.length+' modelos de todas las páginas de esta vista.';
  updateModelButtons();
}
function updateModelButtons(){
  const i=$('#stockModels').selectedIndex;
  for(const button of $$('#stockMoves button')){
    button.disabled=i<0 || (['up','first'].includes(button.dataset.move)?i===0:i>=modelRows.length-1);
  }
}
async function loadStockModels(force=false){
  if(!$('#manualStockPanel').open)return;
  const params=rulesParams(currentRules()), options=exclusionRequest();
  params.set('modelsOnly','1');
  const scope=params.toString()+(options.body||'');
  if(!force && modelScope===scope)return;
  modelScope=scope;
  const request=++modelRequest;
  modelRows=[];
  showModels();
  $('#stockModelStatus').textContent='Cargando modelos…';
  try{
    const rows=await api('/api/stock?'+params,options);
    if(request!==modelRequest)return;
    const ranks=new Map(modelSequence.map((id,i)=>[id,i]));
    modelRows=rows.sort((a,b)=>(ranks.get(a.id)??ranks.size)-(ranks.get(b.id)??ranks.size));
    showModels();
  }catch(error){
    if(request!==modelRequest)return;
    modelScope='';
    $('#stockModelStatus').textContent=error.message;
  }
}
function manualOrderChanged(){
  syncTabDownload();
  renderGridState();
}
$('#manualStockPanel').addEventListener('toggle',()=>loadStockModels(true));
$('#reloadStockModels').addEventListener('click',()=>loadStockModels(true));
$('#stockModels').addEventListener('change',updateModelButtons);
$('#manualStockEnabled').addEventListener('change',()=>{
  if($('#manualStockEnabled').checked && !modelSequence.length)modelSequence=modelRows.map(row=>row.id);
  manualOrderChanged();
});
$('#stockMoves').addEventListener('click',event=>{
  const i=$('#stockModels').selectedIndex;
  const target={first:0,up:i-1,down:i+1,last:modelRows.length-1}[event.target.dataset.move];
  if(i<0||!Number.isInteger(target)||target<0||target>=modelRows.length)return;
  const [row]=modelRows.splice(i,1);
  modelRows.splice(target,0,row);
  // Mantener las posiciones de modelos temporalmente ausentes.
  const visible=new Set(modelRows.map(item=>item.id));
  const known=new Set(modelSequence);
  const slots=modelSequence.concat([...visible].filter(id=>!known.has(id)));
  let next=0;
  modelSequence=slots.map(id=>visible.has(id)?modelRows[next++].id:id);
  $('#manualStockEnabled').checked=true;
  showModels(target);
  $('#stockModels').options[target].scrollIntoView({block:'nearest'});
  manualOrderChanged();
});
function readCriteria(){
  return priorities.map(i=>{
    const field=$('#sortField'+i).value;
    return field ? $('#sortDir'+i).value+field : '';
  }).filter(Boolean).join(',');
}
function refreshOrderControls(){
  const fields=priorities.map(i=>$('#sortField'+i).value);
  for(const i of priorities){
    const select=$('#sortField'+i);
    $('#sortDir'+i).disabled=!select.value;
    for(const option of select.options||[]){
      option.disabled=Boolean(option.value && option.value!==select.value && fields.includes(option.value));
    }
  }
}
function setStockOrder(value=''){
  modelRequest++;
  modelScope='';
  modelRows=[];
  $('#stockModels').innerHTML='';
  modelSequence=value.models||[];
  $('#manualStockEnabled').checked=Boolean(value.enabled);
  const keys=(value.criteria??value).split(',');
  for(const i of priorities){
    const key=keys[i-1]||'';
    $('#sortField'+i).value=key.replace(/^-/,'');
    $('#sortDir'+i).value=key.startsWith('-')?'-':'';
  }
  refreshOrderControls();
}
setStockOrder();
$('#stockOrderControls').addEventListener('change',()=>{
  refreshOrderControls();
  syncTabDownload();
  loadStockModels();
  renderGridState();
  $('#downloadView').href='/api/export/download?'+rulesParams(currentRules());
});
$('#pdfPalette').addEventListener('change', () => renderGridState());
$('#singlesExcelFormat').addEventListener('change',()=>$('#excelColumns').dispatchEvent(new Event('change')));
$('#excelStockSheets').addEventListener('change',()=>$('#excelColumns').dispatchEvent(new Event('change')));
$('#excelColumns').addEventListener('change', () => {

  selectedExcelColumns = [...Array.from(document.querySelectorAll('#excelColumns input:checked')).map(input => input.dataset.column),...Array.from(document.querySelectorAll('#excelStockSheets input:not(:checked)')).map(input=>input.dataset.stockSheet),...($('#singlesExcelFormat').value==='list'?['singlesList']:[])];

  renderGridState();

  $('#downloadView').href = '/api/export/download?' + rulesParams(currentRules());

});





async function api(url, options = {}) {

  const { timeoutMs = 20000, ...fetchOptions } = options;

  const response = await fetch(url, {

    ...fetchOptions,

    headers: { 'Content-Type': 'application/json', ...(viewCompanyId && !url.startsWith('/api/auth/login') && !url.startsWith('/api/auth/logout') ? { 'X-Company-ID': viewCompanyId } : {}), ...(fetchOptions.headers || {}) },

    signal: fetchOptions.signal || AbortSignal.timeout(timeoutMs)

  });

  if (response.status === 401) { showLogin(); throw new Error('La sesión venció'); }

  const data = response.status === 204 ? null : await response.json();

  if (!response.ok) throw Object.assign(new Error(data?.error || 'No se pudo completar la operación'),{status:response.status});

  return data;

}



function money(value) { return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(Number(value || 0)); }

function integer(value) { return new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Number(value || 0)); }

function dateTime(value) { return value ? new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(value)) : 'Sin actualizaciones'; }

function escapeHtml(value) { return String(value ?? '').replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char])); }



function toast(message, isError = false) {

  const element = $('#toast'); element.textContent = message;

  element.classList.toggle('error-toast', isError); element.classList.remove('hidden');

  setTimeout(() => element.classList.add('hidden'), 4200);

}



function showLogin() { $('#smtpModal').classList.add('hidden');$('#smtpPassword').value=''; clearPasswordForm(); $('#companyModal').classList.add('hidden'); $('#usersModal').classList.add('hidden'); $('#loginView').classList.remove('hidden'); $('#appView').classList.add('hidden'); }

async function showApp() {

  const companies = (await api('/api/auth/companies')).data;
  $('#viewCompanyField').classList.toggle('hidden', companies.length < 2);
  if (companies.length > 1) {

    $('#viewCompany').innerHTML = companies.map(company => `<option value="${company.ID_EMPRESA}">${escapeHtml(company.NOMBRE)} (${escapeHtml(company.CODIGO)})</option>`).join('');

    $('#viewCompany').value = String(state.user.companyId);

    $('#viewCompanyHint').textContent = 'Cambiar de empresa';

  }

  selectedProducts.clear(); selectionScope = '';

  for (const picker of Object.values(pickers)) picker.setValues([]);

  selectedGrid = null; excludedCodes.clear(); $('#positiveStock').checked = false; $('#gridName').value = '';

  renderSchedule();

  applyGridRules({});

  renderGridState(); loadGrids().catch(error => toast(error.message, true));

  await loadFilters();

  $('#loginView').classList.add('hidden'); $('#appView').classList.remove('hidden');

  $('#smtpButton').classList.toggle('hidden',!state.user.isSuperAdmin);
  $('#companyName').textContent = state.user.companyName;
  $('#refreshButton').classList.toggle('hidden', !canGrid('refreshStock'));

  $('#companyHeading').textContent = `GRILLA ${state.user.companyName}`;

  $('#userName').textContent = state.user.name; $('#userRole').textContent = state.user.isSuperAdmin ? 'Superadministrador' : state.user.role;

  document.body.classList.toggle('is-consultation', state.user.role !== 'ADMIN');
  $('#fashionButton').classList.toggle('hidden', !state.user.fashionEnabled);
  $('#fashionButton').href = '/moda.html' + (viewCompanyId ? '?company=' + encodeURIComponent(viewCompanyId) : '');
  $('#meliButton').classList.toggle('hidden', String(state.user.companyCode) !== '0' || Boolean(state.user.brandRestricted));
  $('#meliButton').href = '/meli.html' + (viewCompanyId ? '?company=' + encodeURIComponent(viewCompanyId) : '');

  $$('.admin-only').forEach((element) => element.classList.toggle('hidden', state.user.role !== 'ADMIN'));

}



async function login(event) {

  event.preventDefault(); $('#loginError').textContent = '';

  try {

    const data = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: $('#loginUser').value, password: $('#loginPassword').value }) });

    if (viewCompanyId) { location.assign(location.pathname); return; }

    state.user = (await api('/api/auth/me')).user; state.page = 1; state.type = ''; $('#searchInput').value = ''; await showApp(); await Promise.all([loadSummary(), loadStock()]);

  } catch (error) { $('#loginError').textContent = error.message; }

}



async function loadSession() {

  try { state.user = (await api('/api/auth/me')).user; await showApp(); await Promise.all([loadSummary(), loadStock()]); }

  catch { showLogin(); }

}



let summaryRequestVersion = 0;
async function loadSummary() {

  const version = ++summaryRequestVersion;
  const params = new URLSearchParams();
  for (const key of ['year','season','rubro','license','brand']) for (const value of pickers[key].values) params.append(key, value);
  const data = await api('/api/stock/summary?' + params,exclusionRequest());
  if (version !== summaryRequestVersion) return;
  const summary = data.stock || {};

  $('#productsCount').textContent = integer(summary.ROWS_COUNT);

  $('#stockTotal').textContent = integer(summary.STOCK_TOTAL);

  $('#moduleStock').textContent = integer(summary.MODULE_STOCK);

  $('#singleStock').textContent = integer(summary.SINGLE_STOCK);

  $('#lastUpdate').textContent = `Última actualización válida: ${dateTime(data.lastImport?.FINISHED_AT || summary.LAST_UPDATE)}`;



}



function productPhoto(row) {
  const params = new URLSearchParams({ code: row.COD_ALFA, viewCompanyId: String(state.user.companyId) });
  if (viewCompanyId) params.set('viewCompanyId', viewCompanyId);
  return `<td class="product-photo-cell"><button type="button" class="product-photo" aria-label="${escapeHtml('Ampliar foto de ' + row.DMODC)}"><img loading="lazy" decoding="async" src="/api/stock/image?${escapeHtml(params.toString())}" alt="${escapeHtml(row.DMODC + ' ' + row.DCOLORC)}"><span hidden>Sin imagen</span></button></td>`;
}
function rowHtml(row) {

  if (row.GROUPED_SINGLE) return singleRowHtml(row);

  const adminCell = canSelectStock() ? `<td><input class="row-check" data-kind="${escapeHtml(row.CLASSIFICATION)}" type="checkbox" value="${escapeHtml(row.COD_ALFA)}"${selectedProducts.has(row.COD_ALFA) ? ' checked' : ''}></td>` : '';

  const possibleActioned = row.CLASSIFICATION !== 'ACCIONADO' && (row.POSSIBLE_ACTIONED === true || row.POSSIBLE_ACTIONED === 1);

  const alert = possibleActioned ? '<span class="actioned-warning" title="El precio mayorista por par es menor que el precio base por par">Posible accionado</span>' : '';

  return `<tr${possibleActioned ? ' class="possible-actioned"' : ''}>${adminCell}${productPhoto(row)}<td><span class="tag">${escapeHtml(row.CLASSIFICATION)}</span>${alert}${tabPicker(row.CLASSIFICATION,[row.COD_ALFA])}</td><td>${escapeHtml(row.COD_ANIO || '—')}</td><td>${escapeHtml(row.DMODC)}</td><td>${escapeHtml(row.DCOLORC)}</td>

    <td>${escapeHtml(row.NIVEL === 950 ? row.DTALLC : row.TALLC)}</td><td>${escapeHtml(row.SEXO)}</td><td>${escapeHtml(row.EDAD)}</td><td>${escapeHtml(row.DISCIPLINA)}</td>

    <td>${escapeHtml(row.COD_ALFA)}${excludeButton([row.COD_ALFA])}</td><td class="number">${integer(row.STOCK)}</td><td class="number">${row.PRICE_BASE == null ? '—' : money(row.PRICE_BASE)}</td><td class="number">${row.PRICE_WHOLESALE == null ? '—' : money(row.PRICE_WHOLESALE)}</td><td class="number">${money(row.PRICE_PUBLIC)}</td></tr>`;

}



function canSelectStock(){return state.user?.role==='ADMIN'||canExclude();}
function singleRowHtml(row) {
  const codes=[...new Set(row.SIZES.flatMap(size=>size.items.map(item=>item.code)))];
  const checkbox=codes.length&&canExclude()
    ? '<input type="checkbox" class="row-check" data-kind="SUELTOS" aria-label="Seleccionar todos los talles de la fila" data-codes="'+escapeHtml(JSON.stringify(codes))+'">' : '';

  const sizes = `<table class="size-stock" aria-label="Talles y stock"><thead><tr>${row.SIZES.map(size => `<th scope="col">${escapeHtml(size.label)}</th>`).join('')}</tr></thead><tbody><tr>${row.SIZES.map(size => `<td>${integer(size.stock)}</td>`).join('')}</tr></tbody></table>`;

  const details = `<details><summary>Ver por talle</summary>${row.SIZES.map(size => size.items.map(item => `<div class="size-detail"><strong>${escapeHtml(size.label)}</strong> · ${escapeHtml(item.code)} ${tabPicker("SUELTOS",[item.code])} ${excludeButton([item.code],'Excluir código')} · Depósito ${escapeHtml(item.depot)} · Stock ${integer(item.stock)}<br>Base: ${item.base == null ? '—' : money(item.base)} · Mayorista: ${item.wholesale == null ? '—' : money(item.wholesale)} · Público: ${item.public == null ? '—' : money(item.public)}</div>`).join('')).join('')}</details>`;

  const price = value => value == null ? 'Ver por talle' : money(value);

  return `<tr${row.POSSIBLE_ACTIONED ? ' class="possible-actioned"' : ''}>${canSelectStock() ? '<td>'+checkbox+'</td>' : ''}${productPhoto(row)}<td><span class="tag">SUELTOS</span>${tabPicker("SUELTOS",row.SIZES.flatMap(size=>size.items.map(i=>i.code)))}${row.POSSIBLE_ACTIONED ? '<span class="actioned-warning">Posible accionado</span>' : ''}</td><td>${escapeHtml(row.COD_ANIO || '—')}</td><td>${escapeHtml(row.DMODC)}</td><td>${escapeHtml(row.DCOLORC)}</td><td>${sizes}</td><td>${escapeHtml(row.SEXO)}</td><td>${escapeHtml(row.EDAD)}</td><td>${escapeHtml(row.DISCIPLINA)}</td><td>${details}${excludeButton(row.SIZES.flatMap(size=>size.items.map(i=>i.code)),'Excluir fila')}</td><td class="number">${integer(row.STOCK)}</td><td class="number">${price(row.PRICE_BASE)}</td><td class="number">${price(row.PRICE_WHOLESALE)}</td><td class="number">${price(row.PRICE_PUBLIC)}</td></tr>`;

}



let passwordUserId = null;

function clearPasswordForm() {

  passwordUserId = null;

  $('#replacementPassword').value = ''; $('#confirmPassword').value = '';

  $('#passwordError').textContent = ''; $('#changePasswordForm').classList.add('hidden');

}

$('#cancelPassword').addEventListener('click', clearPasswordForm);

$('#changePasswordForm').addEventListener('submit', async event => {

  event.preventDefault();

  if (!passwordUserId) return;

  const id = passwordUserId;

  const password = $('#replacementPassword').value;

  const confirmation = $('#confirmPassword').value;

  if (password !== confirmation) { $('#passwordError').textContent = 'Las contraseñas no coinciden'; return; }

  $('#savePassword').disabled = true; $('#passwordError').textContent = '';

  try {

    await api('/api/users/' + id + '/password', { method: 'PUT', body: JSON.stringify({ password, confirmation }) });

    if (passwordUserId === id) clearPasswordForm();

    toast('Contraseña actualizada.');

  } catch (error) { if (passwordUserId === id) $('#passwordError').textContent = error.message; }

  finally { $('#savePassword').disabled = false; }

}

);

let editingUserId = null;
let accountCompanies = [];
let brandOptions={},brandSelection={},gridPermissions={};
const actionLabels={refreshStock:'Actualizar stock',create:'Crear',edit:'Editar',archive:'Anular',schedule:'Programar',generate:'Generar ahora',email:'Enviar correo',draft:'Descargar correo'};
function renderPermissions(){
  const ids=checkedCompanies();
  $('#gridPermissions').innerHTML=accountCompanies.filter(c=>ids.includes(c.ID_EMPRESA)).map(c=>{
    const id=c.ID_EMPRESA;
    const defaults=$('#newRole').value==='ADMIN'&&!brandSelection[id]?Object.keys(actionLabels):[];
    const actions=gridPermissions[id]??defaults;
    return '<section data-id="'+id+'"><strong>'+escapeHtml(c.NOMBRE)+'</strong>'+
      '<label><input type="checkbox" value="all" '+(actions.length===Object.keys(actionLabels).length?'checked':'')+'>Todas</label>'+
      Object.entries(actionLabels).map(([k,v])=>'<label><input type="checkbox" value="'+k+'" '+(actions.includes(k)?'checked':'')+'>'+v+'</label>').join('')+
      '<button class="secondary" type="button">Usar permisos del rol</button></section>';
  }).join('');
}
$('#gridPermissions').addEventListener('change',({target})=>{
  const section=target.closest('section');
  gridPermissions[section.dataset.id]=target.value==='all'?(target.checked?Object.keys(actionLabels):[]):
    Array.from(section.querySelectorAll('input:checked:not([value="all"])'),el=>el.value);
  renderPermissions();
});
$('#gridPermissions').addEventListener('click',({target})=>{
  if(target.tagName==='BUTTON'){delete gridPermissions[target.closest('section').dataset.id];renderPermissions();}
});
$('#newRole').addEventListener('change',renderPermissions);
function renderBrands(){
  renderPermissions();
  const ids=checkedCompanies();
  $('#brandAccess').innerHTML=accountCompanies.filter(c=>ids.includes(c.ID_EMPRESA)).map(c=>{
    const id=c.ID_EMPRESA, selected=brandSelection[id];
    const names=[...new Set([...(brandOptions[id]||[]),...(selected||[])])];
    return '<section data-company="'+id+'"><strong>'+escapeHtml(c.NOMBRE)+'</strong>'+
      '<label><input type="checkbox" data-all '+(selected?'':'checked')+'>Todas las marcas</label>'+
      names.map(name=>'<label><input type="checkbox" value="'+escapeHtml(name)+'" '+(selected?.includes(name)?'checked':'')+'>'+escapeHtml(name)+'</label>').join('')+'</section>';
  }).join('');
}
$('#brandAccess').addEventListener('change',event=>{
  const input=event.target,section=input.closest('section'),id=section.dataset.company;
  const all=section.querySelector('[data-all]');
  if(input===all && all.checked){
    delete brandSelection[id];
    section.querySelectorAll('input:not([data-all])').forEach(el=>el.checked=false);
  }else{
    all.checked=false;
    brandSelection[id]=Array.from(section.querySelectorAll('input:checked'),el=>el.value);
  }
  renderPermissions();
});
$('#companyChecks').addEventListener('change',renderBrands);
function renderCompanyChecks(ids = []) {
  const home = Number($('#newUserCompany').value);
  $('#companyChecks').innerHTML = accountCompanies.map(({ID_EMPRESA:id,NOMBRE,CODIGO}) =>
    `<label><input type="checkbox" value="${id}" ${id===home?'checked disabled':ids.includes(id)?'checked':''}>
      ${escapeHtml(NOMBRE)} (${escapeHtml(CODIGO)})${id===home?' · Inicial':''}</label>`).join('');
  renderBrands();
}
function checkedCompanies(){
  return Array.from($$('#companyChecks input:checked'), input => Number(input.value));
}
$('#newUserCompany').addEventListener('change',()=>renderCompanyChecks(checkedCompanies()));
function cancelUserEdit() {
  gridPermissions={};
  brandSelection={};
  editingUserId = null;
  $('#userForm').reset();
  $('#newUserCompany').value = String(state.user.companyId);
  renderCompanyChecks();
  $('#newPassword').required = true;
  $('#newPassword').parentElement.classList.remove('hidden');
  $('#userForm button[type="submit"]').textContent = 'Crear usuario';
  $('#cancelUserEdit').classList.add('hidden');
}
async function loadUsers() {

  const result = await api('/api/users');

  const superAdmin = Boolean(state.user?.isSuperAdmin);

  $('#newUserCompanyField').classList.toggle('hidden', !superAdmin);
  $('#companyAccess').classList.toggle('hidden', !superAdmin);

  $('#userCompanyAssignment').textContent = superAdmin ? 'Elegí la empresa de ingreso y marcá las demás empresas a las que podrá acceder el usuario.' : `Empresa asignada: ${state.user?.companyName || ''}. Solo el superadministrador puede editar cuentas compartidas.`;

  if (superAdmin) {

    const companies = (await api('/api/users/companies')).data;

    accountCompanies = companies;
    $('#brandAccessStatus').textContent='Cargando marcas...';
    api('/api/users/brands').then(({data,warnings=[]})=>{
      brandOptions=data;
      $('#brandAccessStatus').textContent=warnings.length?'No se pudieron cargar las marcas de moda de '+warnings.join(', '):'';
      renderBrands();
    }).catch(()=>$('#brandAccessStatus').textContent='No se pudieron cargar las marcas.');

    const selected = editingUserId ? $('#newUserCompany').value : String(state.user.companyId);

    $('#newUserCompany').innerHTML = companies.map(company => `<option value="${company.ID_EMPRESA}">${escapeHtml(company.NOMBRE)} (${escapeHtml(company.CODIGO)})</option>`).join('');

    if (companies.some(company => String(company.ID_EMPRESA) === selected)) $('#newUserCompany').value = selected;
    renderCompanyChecks(editingUserId ? checkedCompanies() : []);

  }

  function companyNames(user){
    if(user.IS_SUPERADMIN)return 'Todas';
    if(!superAdmin)return state.user?.companyName || user.COMPANY_NAME;
    const map=JSON.parse(user.BRANDS_BY_COMPANY || '{}');
    const ids=[user.ID_EMPRESA,...JSON.parse(user.EXTRA_COMPANIES || '[]')];
    return ids.map(id=>{
      const name=accountCompanies.find(c=>c.ID_EMPRESA===id)?.NOMBRE || user.COMPANY_NAME;
      return map[id] ? name+' ('+map[id].join(', ')+(JSON.parse(user.GRID_PERMISSIONS||'{}')[id]?.length?' - Grillas)':' - Consulta)') : name+' (todas)';
    }).join(' / ');
  }
  $('#userRows').innerHTML = result.data.map((user) => `<tr><td>${escapeHtml(user.USERNAME)}</td><td>${escapeHtml(user.FULL_NAME)}</td><td>${escapeHtml(companyNames(user))}</td><td>${user.IS_SUPERADMIN ? 'Superadministrador' : escapeHtml(user.ROLE)}</td>

    <td class="${user.ACTIVE ? 'status-active' : 'status-inactive'}">${user.ACTIVE ? 'Activo' : 'Inactivo'}</td>

    <td><div class="account-buttons">${(!user.IS_SUPERADMIN && !user.SHARED_ACCOUNT) || superAdmin ? `<button class="secondary user-password" data-id="${user.ID_USER}" data-name="${escapeHtml(user.USERNAME)}">Cambiar contraseña</button>` : ''} ${user.SHARED_ACCOUNT && !superAdmin ? "Cuenta compartida" : !user.IS_SUPERADMIN ? `<button class="secondary user-edit" data-id="${user.ID_USER}">Editar</button> <button class="secondary user-toggle" data-id="${user.ID_USER}" data-active="${user.ACTIVE ? 'true' : 'false'}">${user.ACTIVE ? 'Desactivar' : 'Activar'}</button>` : ''}</div></td></tr>`).join('');

  $$('.user-edit').forEach(button => button.addEventListener('click', () => {
    const user = result.data.find(item => item.ID_USER === Number(button.dataset.id));
    editingUserId = user.ID_USER;
    gridPermissions=JSON.parse(user.GRID_PERMISSIONS||"{}");
    brandSelection=JSON.parse(user.BRANDS_BY_COMPANY || '{}');
    $('#newUsername').value = user.USERNAME;
    $('#newFullName').value = user.FULL_NAME;
    $('#newRole').value = user.ROLE;
    $('#newUserCompany').value = String(user.ID_EMPRESA);
    if(superAdmin) renderCompanyChecks(JSON.parse(user.EXTRA_COMPANIES || '[]'));
    $('#newPassword').value = '';
    $('#newPassword').required = false;
    $('#newPassword').parentElement.classList.add('hidden');
    $('#userForm button[type="submit"]').textContent = 'Guardar cambios';
    $('#cancelUserEdit').classList.remove('hidden');
    $('#newUsername').focus();
  }));
  $$('.user-password').forEach(button => button.addEventListener('click', () => {

    clearPasswordForm();

    passwordUserId = Number(button.dataset.id);

    $('#passwordUserTitle').textContent = `Cambiar contraseña de ${button.dataset.name}`;

    $('#changePasswordForm').classList.remove('hidden');

    $('#replacementPassword').focus();

  }));

  $$('.user-toggle').forEach((button) => button.addEventListener('click', async () => {

    try {

      await api(`/api/users/${button.dataset.id}`, { method: 'PATCH', body: JSON.stringify({ active: button.dataset.active !== 'true' }) });

      await loadUsers();

    } catch (error) { toast(error.message, true); }

  }));

}



async function createUser(event) {

  event.preventDefault();

  try {

    await api(editingUserId ? `/api/users/${editingUserId}` : '/api/users', { method: editingUserId ? 'PUT' : 'POST', body: JSON.stringify({

      username: $('#newUsername').value, fullName: $('#newFullName').value,

      password: $('#newPassword').value, role: $('#newRole').value,

      ...(state.user.isSuperAdmin ? { companyId: Number($('#newUserCompany').value), companyIds: checkedCompanies(), gridPermissions:Object.fromEntries(Object.entries(gridPermissions).filter(([id])=>checkedCompanies().includes(Number(id)))), brandsByCompany:Object.fromEntries(Object.entries(brandSelection).filter(([id])=>checkedCompanies().includes(Number(id)))) } : {})

    }) });

    const editedSelf = editingUserId === state.user.id;
    toast(editingUserId ? 'Usuario actualizado.' : 'Usuario creado.'); cancelUserEdit();
    if (editedSelf) await loadSession();
    await loadUsers();

  } catch (error) { toast(error.message, true); }

}



async function loadFilters() {

  const data = await api('/api/stock/filters');

  const lists = data.priceLists || [];

  const previous = $('#priceListFilter').value;

  $('#priceListField').hidden = !lists.length;

  $('#priceListFilter').innerHTML = lists.length

    ? lists.map(item => `<option value="${escapeHtml(item.value)}">${escapeHtml(item.label)}</option>`).join('')

    : '<option value="">Precio habitual</option>';

  $('#priceListFilter').value = lists.some(item => item.value === previous) ? previous : (lists[0]?.value || '');

  pickers.brand.setOptions(data.brands || []);

  pickers.license.setOptions(data.licenses); pickers.rubro.setOptions(data.rubros); pickers.year.setOptions(data.years); pickers.season.setOptions(data.seasons);

}



function currentRules() {

  return { pdfHiddenStock, stockOrder:readStockOrder(), pdfPalette: $('#pdfPalette').value || 'classic', stockTabs, excludedCodes:[...excludedCodes], excelColumns: selectedExcelColumns, brand: pickers.brand.values, priceList: $('#priceListFilter').value, license: pickers.license.values, rubro: pickers.rubro.values, year: pickers.year.values, season: pickers.season.values,

    actioned: $('#actionedFilter').value, level: pickers.level.values, type: state.type, search: $('#searchInput').value.trim(), positiveStock: $('#positiveStock').checked };

}

function rulesParams(rules) {

  const params = new URLSearchParams({ priceList: rules.priceList || '', actioned: rules.actioned || '', type: rules.type, search: rules.search, positiveStock: String(rules.positiveStock) });

  if (viewCompanyId) params.set('viewCompanyId', viewCompanyId);

  const criteria=rules.stockOrder?.criteria??rules.stockOrder;
  if (criteria) params.set('stockOrder',criteria);
  if (rules.excelColumns !== undefined) params.set('excelColumns', JSON.stringify(rules.excelColumns));

  for (const key of ['brand', 'license', 'rubro', 'year', 'season', 'level']) for (const value of rules[key]) params.append(key, value);

  return params;

}



let stockRequestVersion = 0;

function updateSelection() {

  const boxes = $$('.row-check');
  if(!selectedProducts.size)selectionTypes.clear();
  for(const box of boxes){
    const codes=selectionCodes(box);
    const chosen=codes.filter(code=>selectedProducts.has(code));
    for(const code of chosen)selectionTypes.set(code,box.dataset.kind);
    box.checked=chosen.length===codes.length;
    box.indeterminate=chosen.length>0&&!box.checked;
  }



  const checked = boxes.filter(box => box.checked).length;

  $('#selectAll').checked = boxes.length > 0 && checked === boxes.length;

  $('#selectAll').indeterminate = boxes.some(box=>box.indeterminate) || (checked > 0 && checked < boxes.length);

  $('#selectionCount').textContent = `${selectedProducts.size} código(s) seleccionado(s)`;

  $('#excludeSelected').disabled=!canExclude()||!selectedProducts.size;

  const kinds = new Set([...selectedProducts].map(code => selectionTypes.get(code)));
  $('#bulkTab').disabled=!canExclude()||!selectedProducts.size||kinds.has('SUELTOS');
  $('#markActioned').disabled = !kinds.has('MODULOS');
  $('#removeActioned').disabled = !kinds.has('ACCIONADO');
  $('#clearSelection').disabled = selectedProducts.size === 0;

}

function selectionCodes(box){
  return box.dataset.codes ? JSON.parse(box.dataset.codes) : [box.value];
}
function selectStockRow(box,checked){
  for(const code of selectionCodes(box)){
    if(checked)selectedProducts.add(code);
    else selectedProducts.delete(code);
  }
}
async function loadStock() {

  const requestVersion = ++stockRequestVersion;

  const params = rulesParams(currentRules());

  if (selectionScope !== params.toString()) {

    selectedProducts.clear(); selectionScope = params.toString(); updateSelection();

  }

  $('#downloadView').href = '/api/export/download?' + params;
  renderExclusions();
  renderStockTabs();
  for(const id of ['downloadView','downloadSimple'])$('#'+id).dataset.exclusions=exclusionRequest().body||'';
  $('#downloadSimple').href = '/api/export/simple?' + params;

  syncTabDownload();
  loadStockModels();
  params.set('page', state.page); params.set('pageSize', state.pageSize);

  params.set('groupSizes', '1');

  renderGridState();

  const [result] = await Promise.all([api(`/api/stock?${params}`,exclusionRequest()), loadSummary()]);

  if (requestVersion !== stockRequestVersion) return;

  state.total = result.total;
  if(state.page>1 && !result.data.length){
    state.page=Math.max(1,Math.ceil(state.total/state.pageSize));
    return loadStock();
  }

  $('#stockRows').innerHTML = result.data.map(rowHtml).join('') || `<tr><td colspan="${canSelectStock() ? 15 : 14}">No se encontraron productos.</td></tr>`;

  const from = state.total ? (state.page - 1) * state.pageSize + 1 : 0;

  const to = Math.min(state.page * state.pageSize, state.total);

  $('#pageInfo').textContent = `${from}–${to} de ${integer(state.total)}${result.grouped ? ' modelos y colores con stock' : result.groupedSingles ? ' filas (sueltos agrupados)' : ''}`;

  $('#sizeColumnTitle').textContent = result.grouped ? 'Talles y stock' : result.groupedSingles ? 'Curva / talles y stock' : 'Curva / talle';

  $('#prevPage').disabled = state.page <= 1; $('#nextPage').disabled = to >= state.total;

  updateSelection();

}



async function changeClassification(classification) {

  const sourceKind = classification === 'ACCIONADO' ? 'MODULOS' : 'ACCIONADO';
  const codAlfas = [...selectedProducts].filter(code => selectionTypes.get(code) === sourceKind);

  if (codAlfas.length > 500) return toast('Podés actualizar hasta 500 productos por operación.', true);

  if (!codAlfas.length) return toast('Seleccioná al menos un producto.', true);

  try {

    await api('/api/stock/classification', { method: 'PATCH', body: JSON.stringify({ codAlfas, classification }) });

    codAlfas.forEach(code => selectedProducts.delete(code)); updateSelection();

    state.page = 1;
    toast(`${codAlfas.length} producto(s) actualizado(s).`); await loadStock();

  } catch (error) { toast(error.message, true); }

}



async function refreshStock() {

  if (!confirm('¿Importar ahora el stock de la empresa?')) return;

  const button = $('#refreshButton');

  const progress = $('#refreshProgress');

  button.disabled = true; button.textContent = 'Importando stock…';

  progress.classList.remove('hidden');

  progress.textContent = 'Consultando el estado de la actualización…';

  let monitoring = true, timer, previousId, completed = false;

  const controller = new AbortController();

  const checkProgress = async () => {

    try {

      const latest = (await api('/api/imports')).data[0];

      if (!monitoring || !latest || String(latest.ID_IMPORT) === previousId) return;

      if (latest.STATUS === 'SUCCESS') {

        completed = true;

        controller.abort();

        progress.textContent = `Actualización completa: ${integer(latest.ROW_COUNT)} registros importados.`;

        button.disabled = false; button.textContent = 'Actualizar stock';

        monitoring = false;

        await loadFilters();

        await Promise.all([loadSummary(), loadStock()]);

      } else if (latest.STATUS === 'ERROR') {

        completed = true;

        controller.abort();

        progress.textContent = latest.ERROR_MESSAGE || 'La actualización terminó con un error.';

        button.disabled = false; button.textContent = 'Actualizar stock';

        monitoring = false;

      }

    } catch {

      if (monitoring) progress.textContent = 'No se pudo consultar el avance. El servidor puede seguir procesando; no repitas la actualización todavía.';

    } finally {

      if (monitoring) timer = setTimeout(checkProgress, 4000);

    }

  };

  try {

    const delegated = state.user?.role === 'CONSULTA';
    if (!delegated) previousId = String((await api('/api/imports')).data[0]?.ID_IMPORT || '');

    progress.textContent = 'Importando el archivo de stock…';

    if (!delegated) timer = setTimeout(checkProgress, 1500);

    const result = await api('/api/imports/run', { method: 'POST', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(600000)]) });

    progress.textContent = delegated ? 'Stock actualizado. Se muestran solo tus marcas habilitadas.' : `Actualización completa: ${integer(result.rowCount)} registros importados.`;

    toast(delegated ? 'Stock actualizado.' : `Actualización completa: ${integer(result.rowCount)} registros.`);

    await loadFilters();

    await Promise.all([loadSummary(), loadStock()]);

  } catch (error) {

    if (!completed) {

      const message = ['TimeoutError', 'AbortError', 'TypeError'].includes(error.name)

        ? 'Se perdió la respuesta del servidor. El proceso puede continuar; recargá la página para consultar su estado antes de reintentar.'

        : error.message;

      progress.textContent = message; toast(message, true);

    }

  } finally {

    monitoring = false; clearTimeout(timer);

    button.disabled = false; button.textContent = 'Actualizar stock';

  }

}



$('#loginForm').addEventListener('submit', login);

$('#logoutButton').addEventListener('click', async () => { await api('/api/auth/logout', { method: 'POST' }); state.user = null; showLogin(); });

$$('.nav-item[data-type]').forEach((button) => button.addEventListener('click', async () => {

  $$('.nav-item').forEach((item) => item.classList.remove('active')); button.classList.add('active');

  state.type = button.dataset.type; state.page = 1; $('#viewTitle').textContent = button.textContent;
  try {
    await loadStock();
    if (state.type === button.dataset.type) {
      $('#stockTableScroll').scrollIntoView({ behavior: 'instant', block: 'start' });
    }
  } catch (error) { toast(error.message, true); }

}));

$('#searchInput').addEventListener('input', () => { clearTimeout(state.searchTimer); state.searchTimer = setTimeout(() => { state.page = 1; loadStock().catch((e) => toast(e.message, true)); }, 350); });

for (const selector of ['#brandFilter', '#priceListFilter', '#licenseFilter', '#rubroFilter', '#yearFilter', '#seasonFilter', '#levelFilter', '#positiveStock', '#actionedFilter']) $(selector).addEventListener('change', () => {

  state.page = 1; loadStock().catch(error => toast(error.message, true));

});

$('#clearFilters').addEventListener('click', () => {

  clearTimeout(state.searchTimer);

  for (const picker of Object.values(pickers)) picker.setValues([]);

  $('#searchInput').value = ''; $('#positiveStock').checked = false; $('#actionedFilter').value = '';

  state.page = 1; loadStock().catch(error => toast(error.message, true));

});

$('#prevPage').addEventListener('click', () => { state.page -= 1; loadStock().catch((e) => toast(e.message, true)); });

$('#nextPage').addEventListener('click', () => { state.page += 1; loadStock().catch((e) => toast(e.message, true)); });

$('#selectAll').addEventListener('change', (event) => {

  $$('.row-check').forEach(box => selectStockRow(box,event.target.checked));

  updateSelection();

});

$('#stockRows').addEventListener('change', event => {

  if (!event.target.matches('.row-check')) return;

  selectStockRow(event.target,event.target.checked);

  updateSelection();

});

$('#clearSelection').addEventListener('click', () => { selectedProducts.clear(); updateSelection(); });

$('#removeActioned').addEventListener('click', () => changeClassification('MODULOS'));

$('#markActioned').addEventListener('click', () => changeClassification('ACCIONADO'));

$('#refreshButton').addEventListener('click', refreshStock);

$('#usersButton').addEventListener('click', async () => {

  $('#usersModal').classList.remove('hidden');

  try { await loadUsers(); } catch (error) { toast(error.message, true); }

});

$('#closeUsers').addEventListener('click', () => { clearPasswordForm(); $('#usersModal').classList.add('hidden'); });

$('#usersModal').addEventListener('click', (event) => { if (event.target === $('#usersModal')) { clearPasswordForm(); $('#usersModal').classList.add('hidden'); } });

$('#userForm').addEventListener('submit', createUser);
$('#cancelUserEdit').addEventListener('click', cancelUserEdit);

$('#companyButton').addEventListener('click', async () => {

  try {

    const data = await api('/api/company');

    $('#companyCode').textContent = `${data.NOMBRE} · Código: ${data.CODIGO}`;

    $('#companyStockFtp').value=data.STOCK_FTP_PATH || '';
    $('#companyFashionFtp').value=data.FASHION_FTP_PATH || '';
    $('#companySource').value = data.SOURCE_FILE || '';

    $('#companyExcel').value = data.EXCEL_PATH || '';

    $('#companyImages').value = data.IMAGE_DIRECTORY || '';

    $('#companyFactor').value = data.PUBLIC_PRICE_FACTOR;

    const factorBaseRows = [

      ...(data.brands || []).map(MARCA => ({ MARCA, LICENCIA: '', RUBRO: '', specific: false })),

      ...(data.combinations || []).map(row => ({ ...row, specific: true }))

    ];

    const factorRows = ['', ...(data.priceLists || [])].flatMap(list => factorBaseRows.map(row => ({ ...row, list })));
    $('#companyPriceFactors').innerHTML = factorRows.map(row => `<tr><td>${escapeHtml(row.list || 'Todas')}</td><td>${escapeHtml(row.MARCA || 'Sin marca')}</td><td>${row.specific ? escapeHtml(row.LICENCIA || 'Sin licencia') : 'Todas'}</td><td>${row.specific ? escapeHtml(row.RUBRO || 'Sin rubro') : 'Todos'}</td>${[950,900].map(level => {

      const factor = (data.priceFactors || []).find(rule => (rule.LISTA || '') === row.list && rule.MARCA === row.MARCA && rule.NIVEL === level && Boolean(rule.ESPECIFICO) === row.specific && (!row.specific || (rule.LICENCIA === row.LICENCIA && rule.RUBRO === row.RUBRO)))?.FACTOR;

      return `<td><input class="company-price-factor" data-list="${escapeHtml(row.list)}" data-brand="${escapeHtml(row.MARCA)}" data-specific="${row.specific}" data-license="${escapeHtml(row.LICENCIA)}" data-rubro="${escapeHtml(row.RUBRO)}" data-level="${level}" type="number" min="0.0001" max="99999" step="0.0001" value="${factor ?? ''}" placeholder="${row.specific ? 'Marca / general' : 'General'}" aria-label="${escapeHtml([row.MARCA, row.LICENCIA, row.RUBRO].join(' '))} ${level === 950 ? 'módulo' : 'suelto'}"></td>`;

    }).join('')}</tr>`).join('') || '<tr><td colspan="6">Importá el stock para obtener las combinaciones de la empresa.</td></tr>';

    setupFactorFilters();
    $('#companyRetention').value = data.RETENTION_DAYS;

    $('#companyError').textContent = data.fashionWarning || '';

    $('#companyModal').classList.remove('hidden');

  } catch (error) { toast(error.message, true); }

});

$('#closeCompany').addEventListener('click', () => $('#companyModal').classList.add('hidden'));

$('#companyModal').addEventListener('click', event => { if (event.target === $('#companyModal')) $('#companyModal').classList.add('hidden'); });

function setupFactorFilters() {
  const body = $('#companyPriceFactors');
  const filters = Array.from($('#factorFilters').querySelectorAll('select:not(#factorState)'));
  const state = $('#factorState');
  const rows = Array.from(body.rows).filter(row => row.cells.length === 6).map(row => ({
    row, labels: Array.from(row.cells).slice(0,4).map(cell => cell.textContent),
    inputs: row.querySelectorAll('.company-price-factor')
  }));
  filters.forEach((select,i) => {
    const values = [...new Set(rows.map(entry => entry.labels[i]))].sort((a,b)=>a.localeCompare(b,'es',{numeric:true}));
    select.replaceChildren(new Option('Sin filtro',''), ...values.map(value =>
      new Option(['Todas','Todos'].includes(value) ? value+' (general)' : value,value)));
  });
  function apply() {
    const chosen = filters.map(select => select.value);
    let count = 0;
    for (const {row,labels,inputs} of rows) {
      const moduleSet = inputs[0].value !== '', singleSet = inputs[1].value !== '';
      const matches = {any:moduleSet || singleSet, module:moduleSet, single:singleSet, empty:!moduleSet && !singleSet};
      row.hidden = chosen.some((v,i)=>v && v!==labels[i]) || Boolean(state.value && !matches[state.value]);
      if (!row.hidden) count++;
    }
    $('#factorCount').textContent = count+' de '+rows.length+' combinaciones visibles. Al guardar se incluyen también las filas ocultas.';
    body.closest('.table-wrap').scrollTop = 0;
  }
  function clear() {
    for (const select of [...filters,state]) select.value = '';
    apply();
  }
  $('#factorFilters').onchange = apply;
  $('#factorClear').onclick = clear;
  for (const {inputs} of rows) for (const input of inputs) input.oninvalid = clear;
  clear();
}

$('#companyForm').addEventListener('submit', async event => {

  event.preventDefault();

  const button = event.target.querySelector('button[type="submit"]');

  button.disabled = true;

  try {

    await api('/api/company', { method: 'PUT', body: JSON.stringify({

      stockFtpPath: $('#companyStockFtp').value, fashionFtpPath: $('#companyFashionFtp').value, sourceFile: $('#companySource').value, excelPath: $('#companyExcel').value,

      imageDirectory: $('#companyImages').value,

      publicPriceFactor: Number($('#companyFactor').value), retentionDays: Number($('#companyRetention').value),

      priceFactors: $$('.company-price-factor').filter(input => input.value !== '').map(input => ({ list: input.dataset.list, brand: input.dataset.brand, specific: input.dataset.specific === 'true', license: input.dataset.license, rubro: input.dataset.rubro, level: Number(input.dataset.level), factor: Number(input.value) }))

    }) });

    state.user.fashionEnabled=Boolean($('#companyFashionFtp').value.trim());
    $('#fashionButton').classList.toggle('hidden', !state.user.fashionEnabled);
    $('#companyModal').classList.add('hidden'); toast('Configuración guardada para esta empresa. Se usará en la próxima actualización de datos.'); await loadStock();

  } catch (error) { $('#companyError').textContent = error.message; }

  finally { button.disabled = false; }

});

function normalizedRulesKey(rules) {

  return JSON.stringify({ pdfHiddenStock:pdfVisibility(rules), stockOrder:rules.stockOrder||'', pdfPalette:rules.pdfPalette||'classic', stockTabs:rules.stockTabs||[], excludedCodes:[...(rules.excludedCodes||[])].sort(), excelColumns: [...(rules.excelColumns || defaultExcelColumns)].sort(), brand: [...(rules.brand || [])].sort(), priceList: rules.priceList || '', license: [...(rules.license || [])].sort(), rubro: [...rules.rubro].sort(), year: [...rules.year].sort(),

    season: [...rules.season].sort(), level: [...rules.level].sort(), type: rules.type, search: rules.search, positiveStock: rules.positiveStock, actioned: rules.actioned || '' });

}



function canGrid(action){return state.user?.gridActions?.includes(action)??(state.user?.role==='ADMIN');}
function renderGridState() {
  $$('.stock-selection').forEach(el=>el.classList.toggle('hidden',!canSelectStock()));
  $('#excludeSelected').classList.toggle('hidden',!canExclude());
  const manageable=Boolean(selectedGrid && selectedGrid.canManage!==false);
  $('#gridEditor').classList.toggle('hidden',!['create','edit','archive'].some(canGrid));
  $('#schedulePanel').classList.toggle('hidden',!['schedule','generate','email','draft'].some(canGrid));
  for(const [id,key] of Object.entries({createGrid:'create',updateGrid:'edit',archiveGrid:'archive',saveSchedule:'schedule',saveGridMail:'schedule',generateGridNow:'generate',emailGridNow:'email',downloadGridEmail:'draft'})){
    $('#'+id).classList.toggle('hidden',!canGrid(key));
  }
  $('#exportPath').readOnly=state.user?.role!=='ADMIN';
  $('#scheduleHelp').classList.toggle('hidden',state.user?.role!=='ADMIN');
  $('#gridEmailEnabled').disabled=!canGrid('email')||!canGrid('schedule');
  for(const id of ['exportFormat','pdfGrouping','exportTime','exportEnabled','gridEmailRecipients','gridEmailSubject','gridEmailBody'])$('#'+id).disabled=!canGrid('schedule');

  const rules = selectedGrid?.rules;
  const parts = [];
  if (rules) {
    if(rules.stockTabs?.length)parts.push('Solapas: '+rules.stockTabs.map(t=>t.name).join(', '));
    if(rules.excludedCodes?.length)parts.push("Códigos excluidos: "+rules.excludedCodes.length);
    for (const [key, label] of [['brand','Marca'],['license','Licencia'],['rubro','Rubro'],['year','Año'],['season','Temporada'],['level','Tipo producto']]) {
      if (rules[key]?.length) parts.push(label + ': ' + rules[key].map(value => key === 'level' ? ({'950':'Módulo','900':'Suelto'}[value] || value) : value).join(', '));
    }
    if (rules.priceList) { const list = JSON.parse(rules.priceList); parts.push('Lista: ' + list[0]); parts.push('Versión: ' + list[1]); }
    if (rules.type) parts.push('Vista: ' + rules.type);
    if (rules.actioned) parts.push('Clasificación: ' + ({confirmed:'Accionados',regular:'Regulares',modules:'Pasados a módulos',pending:'Pendientes de clasificar',classified:'Todos los clasificados',possible:'Posibles accionados',unconfirmed:'Sin confirmar como accionado'}[rules.actioned] || rules.actioned));
    if (rules.positiveStock) parts.push('Stock: Mayor que 0');
    if (rules.search) parts.push('Búsqueda: ' + rules.search);
  }
  $('#gridRulesSummary').innerHTML = rules ? '<strong class="grid-filters-title">Filtros guardados</strong>' + (parts.length ? parts.map(part => {
    const separator = part.indexOf(':');
    return `<span class="grid-filter-chip"><strong>${escapeHtml(part.slice(0, separator))}:</strong> ${escapeHtml(part.slice(separator + 1).trim())}</span>`;
  }).join('') : '<span>Todos los productos</span>') : '';


  $('#gridSchedule').disabled = savingSchedule || !manageable;

  $('#updateGrid').disabled = !manageable;

  $('#archiveGrid').disabled = !manageable;

  $('#manualGroupLabel').classList.toggle('hidden', !selectedGrid && !canGrid('create'));
  $('#pdfGrouping').disabled=!canGrid('schedule')||$('#exportFormat').value==='excel';
  $('#downloadGridPdf').classList.toggle('hidden', !selectedGrid);
  $('#downloadGrid').classList.toggle('hidden', !selectedGrid);

  if (!selectedGrid) {

    $('#gridStatus').textContent = 'Vista libre: elegí filtros y guardalos con un nombre para crear una grilla.';

    return;

  }

  $('#downloadGrid').href = `/api/export/download?gridId=${selectedGrid.ID_GRID}${viewCompanyId ? '&viewCompanyId=' + encodeURIComponent(viewCompanyId) : ''}`;


  updatePdfLink();

  const groupingChanged=$('#manualGroup').value!==(selectedGrid.PDF_GROUPING||'none');
  const changed = groupingChanged || normalizedRulesKey(currentRules()) !== normalizedRulesKey(selectedGrid.rules)

    || (canGrid('edit') && $('#gridName').value.trim() !== selectedGrid.NAME);

  if(groupingChanged){
    const help=manageable&&canGrid('edit')?'Usá «Guardar cambios» para aplicar la agrupación a la grilla y a los PDF programados.'
      :manageable&&canGrid('schedule')?'Usá «Guardar programación» para conservar la agrupación.':'La selección se aplica solo a esta descarga.';
    $('#gridStatus').textContent='Agrupación del PDF modificada. '+help;
    return;
  }
  $('#gridStatus').textContent = changed

    ? `Vista modificada de «${selectedGrid.NAME}». La grilla guardada conserva sus reglas hasta guardar los cambios.`

    : `«${selectedGrid.NAME}» usa el stock vigente. Selecciones del mismo filtro se combinan; los distintos filtros se cumplen juntos.`;

}



async function loadGrids() {

  const data = (await api('/api/grids')).data;

  $('#savedGrid').innerHTML = '<option value="">Vista libre</option>' + data.map(grid => `<option value="${grid.ID_GRID}">${escapeHtml(grid.NAME)}</option>`).join('');

  if (selectedGrid && !data.some(grid => grid.ID_GRID === selectedGrid.ID_GRID)) selectedGrid = null;

  $('#savedGrid').value = selectedGrid ? String(selectedGrid.ID_GRID) : '';

  renderGridState();

}



function applyGridRules(rules) {
  $('#manualGroup').value=$('#pdfGrouping').value=selectedGrid?.PDF_GROUPING||'none';
  setStockOrder(rules.stockOrder);
  $('#pdfPalette').value = rules.pdfPalette || 'classic';
  stockTabs=StockTabs.normalize(rules.stockTabs);
  renderStockTabs();
  excludedCodes.clear();
  for(const code of rules.excludedCodes||[])excludedCodes.add(code);

  selectedExcelColumns = rules.excelColumns;
  pdfHiddenStock=pdfVisibility(rules);
  $('#pdfStockSheets').innerHTML=Object.entries(stockSheetOptions).map(([key,label])=>
    '<label><input type="checkbox" data-pdf-stock="'+key+'" '+(pdfHiddenStock.includes(key)?'':'checked')+'> '+label+'</label>').join('');

  renderExcelColumns();

  clearTimeout(state.searchTimer);

  if (rules.priceList) {

    const select = $('#priceListFilter');

    if (![...select.options].some(option => option.value === rules.priceList)) {

      select.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(rules.priceList)}">Lista guardada no disponible</option>`);

    }

    select.value = rules.priceList;

  }

  for (const key of ['brand', 'license', 'rubro', 'year', 'season', 'level']) pickers[key].setValues(rules[key] || []);

  $('#positiveStock').checked = Boolean(rules.positiveStock);

  $('#actionedFilter').value = rules.actioned || '';

  $('#searchInput').value = rules.search || '';

  state.type = rules.type || ''; state.page = 1;

  $$('.nav-item[data-type]').forEach(button => {

    button.classList.toggle('active', button.dataset.type === state.type);

    if (button.dataset.type === state.type) $('#viewTitle').textContent = button.textContent;

  });

}



let gridSelectionVersion = 0;

$('#savedGrid').addEventListener('change', async () => {

  if(mailDirty()&&!confirm('¿Descartar los cambios de correo y programación sin guardar?')){
    $('#savedGrid').value=selectedGrid.ID_GRID;
    return;
  }
  const selectionVersion = ++gridSelectionVersion;

  try {

    const id = $('#savedGrid').value;

    const grid = id ? await api(`/api/grids/${id}`) : null;

    if (selectionVersion !== gridSelectionVersion) return;

    selectedGrid = grid;
    $('#manualGroup').value=grid?.PDF_GROUPING||'none';
    $('#manualGridStatus').textContent='';

    renderSchedule();

    $('#gridName').value = selectedGrid?.NAME || '';

    applyGridRules(selectedGrid?.rules || {});

    renderGridState(); await loadStock();

  } catch (error) { toast(error.message, true); }

});



async function saveGrid(update) {

  const button = $(update ? '#updateGrid' : '#createGrid');

  if (update && !selectedGrid) return;
  const keepSchedule=update && mailDirty();
  if(!update && mailDirty()&&!confirm('La nueva grilla se crea sin programación. ¿Descartar los cambios de correo pendientes?'))return;

  const name = $('#gridName').value.trim();

  if (!name) return toast('Ingresá un nombre para la grilla.', true);

  button.disabled = true;

  try {

    selectedGrid = await api(update ? `/api/grids/${selectedGrid.ID_GRID}` : '/api/grids', {

      method: update ? 'PUT' : 'POST', body: JSON.stringify({ name, grouping:$('#manualGroup').value, rules: currentRules(), version: selectedGrid?.VERSION })

    });

    $('#gridName').value = selectedGrid.NAME;

    if(keepSchedule)showMailConfig();
    else renderSchedule();
    await loadGrids();
    toast(keepSchedule?'Grilla guardada. Falta guardar el correo y la programación.':update?'Cambios guardados.':'Grilla creada.');

  } catch (error) { toast(error.message, true); }

  finally { button.disabled = update ? !selectedGrid : false; }

}

$('#createGrid').addEventListener('click', () => saveGrid(false));

$('#updateGrid').addEventListener('click', () => saveGrid(true));

$('#gridName').addEventListener('input', renderGridState);

$('#archiveGrid').addEventListener('click', async () => {

  if (!selectedGrid || !confirm(`¿Anular la grilla «${selectedGrid.NAME}»? Dejara de estar disponible para consulta y descarga. Se conserva su registro y el stock no se modifica.`)) return;

  try {

    await api(`/api/grids/${selectedGrid.ID_GRID}`, { method: 'DELETE', body: JSON.stringify({ version: selectedGrid.VERSION }) });

    selectedGrid = null; $('#manualGroup').value='none'; stockTabs=[]; renderStockTabs(); excludedCodes.clear(); refreshExclusions(); renderSchedule(); $('#gridName').value = ''; await loadGrids(); toast('Grilla anulada.');

  } catch (error) { toast(error.message, true); }

});

let manualGridBusy=false;
function updatePdfLink(){
  $('#downloadGridPdf').href=$('#downloadGrid').href+'&format=pdf&grouping='+$('#manualGroup').value;
}
$('#manualGroup').addEventListener('change',()=>{
  $('#pdfGrouping').value=$('#manualGroup').value;
  renderGridState();
});
$('#pdfGrouping').addEventListener('change',()=>{
  $('#manualGroup').value=$('#pdfGrouping').value;
  renderGridState();
});
function syncEmailFormat(choice){
  const format=$('#exportFormat').value;
  const field=$('#gridEmailFormat');
  for(const option of field.options)option.disabled=format!=='both'&&format!==option.value;
  field.value=format==='both'?(choice||format):format;
  field.disabled=!canGrid('schedule')||format!=='both';
}
$('#exportFormat').addEventListener('change',()=>{
  syncEmailFormat($('#gridEmailFormat').value);
  $('#pdfGrouping').disabled=!canGrid('schedule')||$('#exportFormat').value==='excel';
});
let savedMailFields='';
function mailFields(){
  return {
    enabled:$('#exportEnabled').checked,time:$('#exportTime').value,
    path:$('#exportPath').value.trim(),format:$('#exportFormat').value,
    emailFormat:$('#gridEmailFormat').value,emailEnabled:$('#gridEmailEnabled').checked,
    emailRecipients:$('#gridEmailRecipients').value,emailSubject:$('#gridEmailSubject').value,
    emailBody:$('#gridEmailBody').value
  };
}
function mailDirty(){
  return Boolean(selectedGrid && savedMailFields && savedMailFields!==JSON.stringify(mailFields()));
}
function showMailConfig(){
  const grid=selectedGrid, pending=mailDirty(), message=$('#mailConfigStatus');
  message.classList.toggle('pending',pending);
  if(!grid){message.textContent='';return;}
  if(pending){
    message.textContent='Cambios sin guardar en «'+grid.NAME+'». Usá Guardar correo y programación.';
    return;
  }
  const attachments={excel:'Excel',pdf:'PDF',both:'Excel y PDF'};
  const status=!grid.EMAIL_ENABLED?'Desactivado':grid.EXPORT_ENABLED?'Activo':'En pausa hasta activar la exportación diaria';
  const count=(grid.EMAIL_RECIPIENTS||'').split(/[;,]/).filter(Boolean).length;
  message.textContent='«'+grid.NAME+'» · '+status+' · '+attachments[grid.EMAIL_FORMAT||grid.EXPORT_FORMAT||'excel']+' · '+count+' destinatario(s)';
}
$('#gridSchedule').addEventListener('input',showMailConfig);
$('#gridSchedule').addEventListener('change',showMailConfig);
function renderSchedule() {
  $('#exportFormat').value=selectedGrid?.EXPORT_FORMAT||'excel';
  syncEmailFormat(selectedGrid?.EMAIL_FORMAT);
  $('#pdfGrouping').value=$('#manualGroup').value||'none';
  $('#pdfGrouping').disabled=!canGrid('schedule')||$('#exportFormat').value==='excel';
  $('#scheduleSummary').textContent = !selectedGrid ? 'Sin grilla seleccionada'
    : selectedGrid.EXPORT_ENABLED ? `Activa · Todos los días a las ${selectedGrid.EXPORT_TIME} · Hora de Argentina` : 'Desactivada';


  $('#exportEnabled').checked = Boolean(selectedGrid?.EXPORT_ENABLED);

  $('#exportTime').value = selectedGrid?.EXPORT_TIME || '08:00';

  $('#exportPath').value = selectedGrid?.EXPORT_DIRECTORY || selectedGrid?.EXPORT_PATH || '';
  if(state.user?.role!=='ADMIN')$('#exportPath').placeholder='Carpeta personal en el servidor';
  $('#gridEmailEnabled').checked=canGrid('email')&&Boolean(selectedGrid?.EMAIL_ENABLED);
  $('#gridEmailRecipients').value=selectedGrid?.EMAIL_RECIPIENTS||'';
  $('#gridEmailSubject').value=selectedGrid?.EMAIL_SUBJECT||'';
  $('#gridEmailBody').value=selectedGrid?.EMAIL_BODY||'';
  savedMailFields=selectedGrid?JSON.stringify(mailFields()):'';
  showMailConfig();
  if(selectedGrid?.EMAIL_ENABLED)$('#scheduleSummary').textContent+=selectedGrid.EXPORT_ENABLED?' · Correo activo':' · Correo en pausa';
  renderExportStatus();
}

function renderExportStatus(){
  $('#downloadGridEmail').disabled=manualGridBusy||selectedGrid?.EXPORT_STATUS!=='SUCCESS';
  $('#generateGridNow').disabled=manualGridBusy||selectedGrid?.EXPORT_STATUS==='RUNNING'||!selectedGrid?.EXPORT_PATH;
  $('#emailGridNow').disabled=manualGridBusy||selectedGrid?.EXPORT_STATUS!=='SUCCESS'||!selectedGrid?.EMAIL_RECIPIENTS;
  $('#gridEmailStatus').textContent=selectedGrid?.EMAIL_STATUS==='SENT'?'Último correo aceptado por el servidor: '+dateTime(selectedGrid.EMAIL_SENT_AT):selectedGrid?.EMAIL_STATUS==='ERROR'?'Exportación generada. Correo no confirmado: '+selectedGrid.EMAIL_ERROR:'El envío usa el SMTP de esta empresa y los destinatarios guardados. El envío automático requiere exportación diaria activa.';

  const status = selectedGrid?.EXPORT_STATUS;

  $('#scheduleStatus').textContent = !selectedGrid ? 'Guardá o seleccioná una grilla para programarla.'

    : status === 'SUCCESS' ? `Última exportación correcta: ${dateTime(selectedGrid.EXPORT_FINISHED_AT)}`

    : status === 'ERROR' ? `No se pudo exportar: ${selectedGrid.EXPORT_ERROR}. Se volverá a intentar al día siguiente.`

    : status === 'RUNNING' ? 'Generando los archivos en el servidor…'

    : 'Sin ejecuciones registradas.';

}

let checkingSchedule=false;
async function refreshScheduleStatus(){
  const grid=selectedGrid;
  if(checkingSchedule||manualGridBusy||document.hidden||!grid||(!grid.EXPORT_ENABLED&&grid.EXPORT_STATUS!=='RUNNING')||!$('#schedulePanel').open)return;
  checkingSchedule=true;
  try{
    const latest=await api('/api/grids/'+grid.ID_GRID);
    if(manualGridBusy||selectedGrid!==grid||grid.VERSION!==latest.VERSION)return;
    for(const key of ['EXPORT_LAST_DATE','EXPORT_STATUS','EXPORT_FINISHED_AT','EXPORT_ERROR','EMAIL_STATUS','EMAIL_ERROR','EMAIL_SENT_AT']){
      grid[key]=latest[key];
    }
    renderExportStatus();
  }catch{
    if(selectedGrid===grid)$('#scheduleStatus').textContent='No se pudo consultar el estado. Se volverá a consultar en 15 segundos.';
  }finally{checkingSchedule=false;}
}
$('#schedulePanel').addEventListener('toggle',refreshScheduleStatus);
setInterval(refreshScheduleStatus,15000);

async function requestGridAction(grid,action){
  const url='/api/grids/'+grid.ID_GRID;
  try{
    return await api(url+'/'+action,{
      method:'POST',timeoutMs:action==='generate'?15*60*1000:3*60*1000,
      body:JSON.stringify({version:grid.VERSION})
    });
  }catch(error){
    if(!['TimeoutError','AbortError','TypeError','SyntaxError'].includes(error.name))throw error;
    if(action==='email')throw new Error('Se interrumpió la comunicación con el servidor.');
    // Only read status after a lost response. Never repeat the POST.
    const deadline=Date.now()+15*60*1000;
    while(selectedGrid?.ID_GRID===grid.ID_GRID && Date.now()<deadline){
      const latest=await api(url).catch(()=>null);
      if(!latest||latest.VERSION!==grid.VERSION)break;
      if(latest.EXPORT_STATUS!=='RUNNING'){
        if(!latest.EXPORT_FINISHED_AT||latest.EXPORT_FINISHED_AT===grid.EXPORT_FINISHED_AT)break;
        if(latest.EXPORT_STATUS==='SUCCESS')return {grid:latest,ok:true,message:'Exportación guardada en la carpeta de destino. No se envió correo.'};
        if(latest.EXPORT_STATUS==='ERROR')return {grid:latest,ok:false,message:'No se pudo generar: '+latest.EXPORT_ERROR};
        break;
      }
      await new Promise(resolve=>setTimeout(resolve,5000));
    }
    throw new Error('No se pudo confirmar la generación. Volvé a seleccionar la grilla y revisá la última exportación antes de reintentar.');
  }
}

for(const [button,action] of [['generateGridNow','generate'],['emailGridNow','email']]){
 $(`#${button}`).addEventListener('click',async()=>{
  if(manualGridBusy||!selectedGrid)return;
  if(mailDirty())return toast('Guardá primero el correo y la programación de esta grilla.',true);
  const grid=selectedGrid;
  if(action==='email'&&!confirm('¿Enviar los últimos archivos generados de «'+grid.NAME+'» a '+grid.EMAIL_RECIPIENTS+'? Si ya se envió, recibirán otra copia.'))return;
  manualGridBusy=true;$('#generateGridNow').disabled=true;$('#emailGridNow').disabled=true;$('#saveSchedule').disabled=true;
  $('#downloadGridEmail').disabled=true;
  const started=Date.now();
  const progress=()=>{
    if(selectedGrid?.ID_GRID!==grid.ID_GRID)return;
    const seconds=Math.floor((Date.now()-started)/1000);
    const elapsed=Math.floor(seconds/60)+' min '+String(seconds%60).padStart(2,'0')+' s';
    $('#manualGridStatus').textContent=(action==='generate'?'Generando archivos en el servidor':'Enviando correo')+' · '+elapsed+'. Mantené esta página abierta.';
  };
  progress();
  const timer=setInterval(progress,1000);
  try{
   const result=await requestGridAction(grid,action);
   if(selectedGrid?.ID_GRID===grid.ID_GRID){selectedGrid=result.grid;renderExportStatus();$('#manualGridStatus').textContent=result.message;}
   toast(result.message,!result.ok);
  }catch(error){
   const message=action==='email'?'No se pudo confirmar el envío. Revisá su estado y recepción antes de reintentar. '+error.message:error.message;
   if(selectedGrid?.ID_GRID===grid.ID_GRID)$('#manualGridStatus').textContent=message;
   toast(message,true);
  }finally{clearInterval(timer);manualGridBusy=false;$('#saveSchedule').disabled=false;renderExportStatus();}
 });
}

$('#downloadGridEmail').addEventListener('click',async()=>{
 if(manualGridBusy||!selectedGrid)return;
  if(mailDirty())return toast('Guardá primero el correo y la programación de esta grilla.',true);
 const grid=selectedGrid;manualGridBusy=true;$('#downloadGridEmail').disabled=true;$('#generateGridNow').disabled=true;$('#emailGridNow').disabled=true;
 $('#manualGridStatus').textContent='Preparando correo con los adjuntos…';
 try{
  const response=await fetch('/api/grids/'+grid.ID_GRID+'/email-draft',{method:'POST',headers:{'Content-Type':'application/json',...(viewCompanyId?{'X-Company-ID':viewCompanyId}:{})},body:JSON.stringify({version:grid.VERSION})});
  if(!response.ok){const result=await response.json();throw new Error(result.error||'No se pudo descargar el correo');}
  const blob=await response.blob(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Grilla-'+grid.ID_GRID+'.eml';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  $('#manualGridStatus').textContent='Correo descargado. Abrilo en tu cliente para revisarlo y enviarlo. No se envió desde la aplicación.';
 }catch(error){$('#manualGridStatus').textContent=error.message;toast(error.message,true);}
 finally{manualGridBusy=false;renderExportStatus();}
});
$('#saveSchedule').addEventListener('click',saveSchedule);
$('#saveGridMail').addEventListener('click',saveSchedule);
async function saveWhenAvailable(grid,payload){
  const deadline=Date.now()+15*60*1000;
  const body=JSON.stringify(payload);
  while(selectedGrid===grid){
    try{
      return await api('/api/grids/'+grid.ID_GRID+'/schedule',{method:'PUT',body});
    }catch(error){
      // Only retry a refused lock. A lost response may already have committed.
      if(error.status!==423)throw error;
      if(Date.now()>=deadline)throw new Error('La empresa sigue ocupada. Tus cambios siguen en pantalla. Volvé a guardar.');
      if(selectedGrid!==grid)break;
      $('#mailConfigStatus').textContent='Esperando que termine la operación de «'+grid.NAME+'». Se reintentará el guardado automáticamente. Mantené esta página abierta.';
      await new Promise(resolve=>setTimeout(resolve,5000));
    }
  }
  throw new Error('Se canceló el guardado pendiente al cambiar de grilla.');
}
async function saveSchedule(){
  if(!selectedGrid||manualGridBusy||savingSchedule||$('#saveSchedule').disabled)return;
  const gridId=selectedGrid.ID_GRID;
  const name=selectedGrid.NAME;
  const payload={version:selectedGrid.VERSION,...mailFields(),grouping:$('#pdfGrouping').value};
  $('#saveSchedule').disabled=true;
  savingSchedule=true;
  $('#gridSchedule').disabled=true;
  try {
    const updated=await saveWhenAvailable(selectedGrid,payload);
    if (selectedGrid?.ID_GRID === gridId) { selectedGrid = updated; $('#manualGroup').value=updated.PDF_GROUPING||'none'; renderSchedule(); renderGridState(); }

    toast('Correo y programación guardados para «'+name+'».');

  } catch (error) { toast(error.message, true); }

  finally {
    $('#saveSchedule').disabled=false;
    savingSchedule=false;
    $('#gridSchedule').disabled=!selectedGrid||selectedGrid.canManage===false;
    showMailConfig();
  }
}

$('#viewCompany').addEventListener('change', event => {

  const url = new URL(location.href);

  url.searchParams.set('company', event.target.value);

  location.assign(url.href);

});



$('#gridsButton').addEventListener('click', () => {
  const title = $('#gridsTitle');
  title.focus({ preventScroll: true });
  title.closest('.grid-manager').scrollIntoView({ behavior: 'instant', block: 'start' });
});

let automaticStockRefresh=false;
setInterval(async()=>{
  if(automaticStockRefresh||!state.user||document.hidden||$('#refreshButton').disabled)return;
  automaticStockRefresh=true;
  try{await loadStock();}catch(_error){/* Keep the current view when temporarily offline. */}
  finally{automaticStockRefresh=false;}
},600000);

const selectionTypes=new Map();
function syncTabDownload(){
  const stockOrder=readStockOrder();
  $('#downloadView').dataset.exclusions=stockTabs.length||excludedCodes.size||stockOrder.enabled
    ?JSON.stringify({stockTabs,stockOrder,excludedCodes:[...excludedCodes]}):'';
}
function tabPicker(type,codes){

  if(!canExclude())return '';
  return `<div class="stock-tab-slot" data-type="${escapeHtml(type)}" data-codes="${escapeHtml(JSON.stringify(codes))}">${tabOptions(type,codes)}</div>`;
}
function tabOptions(type,codes){
  const habitual=type;
  if(type==='ACCIONADO')type='MODULOS';
  if(!stockTabs.some(t=>t.type===type))return '';
  const unique=[...new Set(codes)];
  const current=new Set(unique.map(code=>stockTabs.findIndex(t=>t.type===type&&t.codes.includes(code))));
  const options=stockTabs.map((tab,i)=>tab.type===type?
    `<option value="${i}" ${current.size===1&&current.has(i)?'selected':''}>${escapeHtml(tab.name)}</option>`:'').join('');
  return `<select class="stock-tab-select" aria-label="Solapa del Excel" data-codes="${escapeHtml(JSON.stringify(unique))}">
    ${current.size>1?'<option disabled selected>Varias solapas</option>':''}
    <option value="-1">Habitual · ${escapeHtml(habitual)}</option>${options}</select>`;
}
function refreshTabControls(){
  renderStockTabs();
  renderGridState();
  syncTabDownload();
  for(const slot of $$('.stock-tab-slot')){
    slot.innerHTML=tabOptions(slot.dataset.type,JSON.parse(slot.dataset.codes));
  }
}
function assignTab(codes,index){
  const moved=new Set(codes);
  for(const tab of stockTabs)tab.codes=tab.codes.filter(code=>!moved.has(code));
  if(index>=0)stockTabs[index].codes.push(...moved);
  refreshTabControls();
}
$('#stockRows').addEventListener('change',event=>{
  const field=event.target;
  if(canExclude()&&field.matches('.stock-tab-select'))assignTab(JSON.parse(field.dataset.codes),Number(field.value));
});
$('#bulkTab').addEventListener('change',event=>{
  const choice=event.target.value;
  event.target.value='';
  if(!canExclude()||!choice)return;
  let index=Number(choice);
  if(!selectedProducts.size)return toast('Marcá los productos que querés asignar.',true);
  if([...selectedProducts].some(code=>selectionTypes.get(code)==='SUELTOS'))return;
  if(choice==='new'){
    const onlyActioned=[...selectedProducts].every(code=>selectionTypes.get(code)==='ACCIONADO');
    const name=prompt('Nombre de la nueva solapa de módulos para los productos seleccionados',
      onlyActioned&&!stockTabs.some(tab=>tab.name.toUpperCase()==='ACCIONADO')?'ACCIONADO':'');
    if(name===null)return;
    index=stockTabs.length;
    if(!changeTabs([...stockTabs,{name,type:'MODULOS',codes:[]}]))return;
  }
  if(index>=0&&[...selectedProducts].some(code => {
    const kind = selectionTypes.get(code);
    return (kind === 'ACCIONADO' ? 'MODULOS' : kind) !== stockTabs[index].type;
  }))
    return toast('Seleccioná solo productos del tipo de la solapa.',true);
  const count=selectedProducts.size;
  assignTab(selectedProducts,index);
  const destination=index<0?'su solapa habitual':stockTabs[index].name;
  toast(count+' producto(s) en «'+destination+'». Guardá la grilla para conservar la asignación.');
  selectedProducts.clear();
  updateSelection();
});
function changeTabs(next){
  try{stockTabs=StockTabs.normalize(next);}
  catch(error){toast(error.message,true);return false;}
  refreshTabControls();
  return true;
}
$('#addStockTab').addEventListener('click',()=>{
  if(changeTabs([...stockTabs,{name:$('#tabName').value,type:$('#tabType').value,codes:[]}]))$('#tabName').value='';
});
function renderStockTabs(){
  $('#stockTabPanel').classList.toggle('hidden',!canExclude());
  $('#stockTabCount').textContent=stockTabs.length?'· '+stockTabs.length+' personalizadas':'';
  const list=$('#stockTabList'),bulk=$('#bulkTab');
  list.replaceChildren();
  bulk.replaceChildren(new Option('Asignar a solapa…',''),new Option('+ Crear solapa y asignar…','new'));
  bulk.disabled=!selectedProducts.size||[...selectedProducts].some(code=>selectionTypes.get(code)==='SUELTOS');
  if(stockTabs.some(tab=>tab.type==='MODULOS'))bulk.add(new Option('Volver a solapa habitual','-1'));
  bulk.classList.toggle('hidden',!canExclude());
  stockTabs.forEach((tab,i)=>{
    if(tab.type==='MODULOS')bulk.add(new Option(tab.name,String(i)));
    const row=document.createElement('div'),title=document.createElement('strong');
    title.textContent=tab.name+' · '+tab.type+' · '+tab.codes.length+' códigos';
    row.append(title);
    function action(label,handler,disabled=false){
      const button=document.createElement('button');
      button.type='button';button.className='secondary';button.textContent=label;
      button.disabled=disabled;button.onclick=handler;row.append(button);
    }
    action('Renombrar',()=>{
      const name=prompt('Nombre de la solapa',tab.name);
      if(name!==null)changeTabs(stockTabs.map(t=>t===tab?{...t,name}:t));
    });
    for(const [label,step] of [['↑',-1],['↓',1]])action(label,()=>{
      const next=[...stockTabs];
      [next[i],next[i+step]]=[next[i+step],next[i]];
      changeTabs(next);
    },!stockTabs[i+step]);
    action('Eliminar',()=>{
      if(!tab.codes.length||confirm('¿Eliminar «'+tab.name+'» y devolver sus productos a la solapa habitual?'))
        changeTabs(stockTabs.filter(t=>t!==tab));
    });
    list.append(row);
  });
}
loadSession();
