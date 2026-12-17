const test=require('node:test');
const assert=require('node:assert/strict');
const {actions,resolvePermissions,serializePermissions,checkGrid,limitRules,present,verifySchedule}=require('../src/services/grid-permissions');
const user={id:4,companyId:3,role:'CONSULTA',gridActions:actions};
const company={allowedBrands:['WAKE']};
const req={user,company};
const grid={ID_EMPRESA:3,CREATED_BY:4,rules:{brand:['WAKE']},EXPORT_PATH:'archivo.xlsx',SCHEDULE_OWNER:4};

test('los permisos se asignan por empresa y solo por superadministrador',()=>{
  const body={companyIds:[1,3],gridPermissions:{3:['create','edit']}};
  assert.throws(()=>serializePermissions({user,body},3),{status:403});
  const json=serializePermissions({user:{isSuperAdmin:true},body},3);
  assert.deepEqual(resolvePermissions(user,json),['create','edit']);
  assert.deepEqual(resolvePermissions({...user,companyId:1},json),[]);
  assert.deepEqual(resolvePermissions({...user,role:'ADMIN'},'{}'),actions);
  assert.deepEqual(resolvePermissions({...user,role:'ADMIN'},'{"3":[]}'),[]);
  body.gridPermissions[3]=['invalid'];
  assert.throws(()=>serializePermissions({user:{isSuperAdmin:true},body},3),{status:400});
});

test('guardar sin filtro fija las marcas autorizadas y protege grillas ajenas o mixtas',()=>{
  const rules={brand:[]};
  limitRules(company,rules);
  assert.deepEqual(rules.brand,['WAKE']);
  assert.throws(()=>limitRules(company,{brand:['OTRA']}),{status:403});
  assert.equal(present(grid,req).canManage,true);
  for(const other of [{CREATED_BY:5},{SCHEDULE_OWNER:null},{rules:{brand:[]}},{rules:{brand:['WAKE','OTRA']}}]){
    const g={...grid,...other};
    assert.throws(()=>checkGrid(req,g),{status:403});
    assert.equal(present(g,req).EXPORT_PATH,undefined);
  }
});

test('la tarea diaria revisa permisos, empresa y marcas antes de generar y enviar',async()=>{
  const row={ID_EMPRESA:3,EXTRA_COMPANIES:"[]",ROLE:'ADMIN',BRANDS_BY_COMPANY:'{"3":["WAKE"]}',GRID_PERMISSIONS:'{"3":["schedule","email"]}'};
  const pool={request:()=>({input:()=>({query:async()=>({recordset:[row]})})})};
  const scheduled={...grid,EMAIL_ENABLED:true};
  await verifySchedule(pool,scheduled);
  for(const override of [{GRID_PERMISSIONS:'{"3":["schedule"]}'},{BRANDS_BY_COMPANY:'{"3":["OTRA"]}'},{ID_EMPRESA:2,EXTRA_COMPANIES:'[]'}]){
    const original={...row};
    Object.assign(row,override);
    await assert.rejects(verifySchedule(pool,scheduled),{status:403});
    Object.assign(row,original);
  }
});
test('el creador puede programar su marca en la carpeta asignada por administración',()=>{
  const {scheduleForUser}=require('../src/services/grid-scheduler');
  const assigned={...grid,NAME:'WAKE',SCHEDULE_OWNER:null,EXPORT_DIRECTORY:'C:\\Grillas',EMAIL_ENABLED:true};
  assert.equal(present(assigned,req).canManage,true);
  const body={enabled:true,time:'13:17',path:'C:\\Otra'};
  const saved=scheduleForUser(body,assigned,user);
  assert.equal(saved.path,'C:\\Grillas\\WAKE.xlsx');
  assert.equal(saved.directory,assigned.EXPORT_DIRECTORY);
  assert.equal(scheduleForUser({enabled:false},assigned,user).directory,assigned.EXPORT_DIRECTORY);
  for(const override of [{ID_EMPRESA:2},{CREATED_BY:5},{SCHEDULE_OWNER:5},{rules:{brand:['OTRA']}}]){
    assert.throws(()=>checkGrid(req,{...assigned,...override}),{status:403});
  }
  for(const gridActions of [[],['email'],['schedule']]){
    assert.throws(()=>checkGrid({...req,user:{...user,gridActions}},assigned),{status:403});
  }
});
