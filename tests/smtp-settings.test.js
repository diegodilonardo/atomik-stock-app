const test=require('node:test'),assert=require('node:assert/strict');
const {validate,seal,unseal}=require('../src/services/smtp-settings');
test('SMTP cifra autenticado y no permite recuperar con otra clave',()=>{
 const env={SMTP_ENCRYPTION_KEY:'a'.repeat(40)},secret='contraseña de prueba';
 const encrypted=seal(secret,env);
 assert.ok(!encrypted.includes(secret));assert.equal(unseal(encrypted,env),secret);
 assert.notEqual(seal(secret,env),encrypted);
 assert.throws(()=>unseal(encrypted,{SMTP_ENCRYPTION_KEY:'b'.repeat(40)}),/descifrar/);
 assert.throws(()=>seal(secret,{}),/SMTP_ENCRYPTION_KEY/);
});
test('valida configuración SMTP sin devolver contraseña',()=>{
 const body={host:'smtp.gmail.com',port:465,secure:true,from:'reportes@midingsrl.com',user:'reportes@midingsrl.com',password:'secret',maxMb:20};
 assert.equal(validate(body).SMTP_SECURE,'true');
 assert.equal(validate(body).SMTP_PASSWORD,undefined);
 for(const change of [{port:0},{host:'smtp://example.com'},{from:'a@example.com;b@example.com'},{secure:'true'},{maxMb:0}])assert.throws(()=>validate({...body,...change}));
});
test('rutas SMTP deniegan acceso a usuarios que no son superadministradores',()=>{
 const router=require('../src/routes/smtp-routes');
 let status,next=false;
 router.stack[0].handle({user:{isSuperAdmin:false}},{status:v=>{status=v;return {json(){}};}},()=>{next=true;});
 assert.equal(status,403);assert.equal(next,false);
 router.stack[0].handle({user:{isSuperAdmin:true}},{},()=>{next=true;});assert.equal(next,true);
});
test('cada empresa usa solo su SMTP y no hereda credenciales globales',async()=>{
 const vm=require('node:vm'),fs=require('node:fs');
 const rows=new Map([[1,{SETTINGS:JSON.stringify({SMTP_HOST:'smtp.uno.test',SMTP_FROM:'uno@example.com'}),VERSION:1}],[2,{SETTINGS:JSON.stringify({SMTP_HOST:'smtp.dos.test',SMTP_FROM:'dos@example.com'}),VERSION:1}]]);
 const pool={request(){let id;return {input(name,type,value){if(name==='company')id=value;return this;},async query(sql){assert.match(sql,/WHERE ID_EMPRESA=@company/);return {recordset:rows.has(id)?[rows.get(id)]:[]};}};}};
 const module={exports:{}};
 vm.runInNewContext(fs.readFileSync('src/services/smtp-settings.js','utf8'),{module,Buffer,process:{env:{SMTP_HOST:'global.test',SMTP_PASSWORD:'global-secret'}},require:id=>id==='../db/pool'?{getPool:async()=>pool,sql:{Int:1}}:id==='./grid-email'?require('../src/services/grid-email'):require(id)});
 assert.equal((await module.exports.settings(1)).SMTP_HOST,'smtp.uno.test');
 assert.equal((await module.exports.settings(2)).SMTP_HOST,'smtp.dos.test');
 assert.equal((await module.exports.publicSettings(3)).host,'');
 await assert.rejects(module.exports.settings(3),/esta empresa/);
});
