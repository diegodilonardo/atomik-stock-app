const crypto=require('node:crypto');
const {recipients}=require('./grid-email');
function key(env=process.env){
 const secret=env.SMTP_ENCRYPTION_KEY||env.JWT_SECRET;
 if(!secret||secret.length<32)throw new Error('Configure SMTP_ENCRYPTION_KEY con al menos 32 caracteres en el servidor.');
 return crypto.createHash('sha256').update('stock-grillas-smtp:'+secret).digest();
}
function seal(value,env){const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key(env),iv),data=Buffer.concat([c.update(value,'utf8'),c.final()]);return [iv,c.getAuthTag(),data].map(b=>b.toString('base64')).join('.');}
function unseal(value,env){try{const [iv,tag,data]=value.split('.').map(v=>Buffer.from(v,'base64'));const c=crypto.createDecipheriv('aes-256-gcm',key(env),iv);c.setAuthTag(tag);return Buffer.concat([c.update(data),c.final()]).toString('utf8');}catch{throw new Error('No se pudo descifrar la contraseña SMTP. Revisá la clave del servidor o guardá la contraseña nuevamente.');}}
function validate(body){
 const fail=()=>{throw Object.assign(new Error('Revisá servidor, puerto, remitente y límite de adjunto SMTP.'),{status:400});};
 if(typeof body.host!=='string'||! /^[a-z0-9.-]+$/i.test(body.host)||body.host.length>253||!Number.isInteger(body.port)||body.port<1||body.port>65535||typeof body.secure!=='boolean'||typeof body.user!=='string'||body.user.length>254||/[\r\n]/.test(body.user)||!Number.isFinite(body.maxMb)||body.maxMb<=0||body.maxMb>100)fail();
 const from=recipients(body.from);if(from.length!==1)fail();
 if(body.password!==undefined&&(typeof body.password!=='string'||body.password.length>2048))fail();
 return {SMTP_HOST:body.host,SMTP_PORT:String(body.port),SMTP_SECURE:String(body.secure),SMTP_USER:body.user.trim(),SMTP_FROM:from[0],SMTP_MAX_ATTACHMENT_MB:String(body.maxMb)};
}
async function row(companyId){if(!Number.isInteger(companyId)||companyId<1)throw new Error('Empresa SMTP inválida');const {getPool,sql}=require('../db/pool');const pool=await getPool();return (await pool.request().input('company',sql.Int,companyId).query('SELECT * FROM dbo.COMPANY_SMTP_SETTINGS WHERE ID_EMPRESA=@company')).recordset[0];}
async function settings(companyId){const saved=await row(companyId);if(!saved)throw new Error('Configurá el correo SMTP de esta empresa antes de enviar sus grillas.');return saved?{...JSON.parse(saved.SETTINGS),SMTP_PASSWORD:saved.PASSWORD_ENCRYPTED?unseal(saved.PASSWORD_ENCRYPTED):''}:{};}
async function publicSettings(companyId){const saved=await row(companyId),v=saved?JSON.parse(saved.SETTINGS):{};return {host:v.SMTP_HOST||'',port:Number(v.SMTP_PORT||587),secure:v.SMTP_SECURE==='true',user:v.SMTP_USER||'',from:v.SMTP_FROM||'',maxMb:Number(v.SMTP_MAX_ATTACHMENT_MB||20),hasPassword:saved?!!saved.PASSWORD_ENCRYPTED:!!v.SMTP_PASSWORD,version:saved?.VERSION||0};}
async function save(body,companyId){
 const v=validate(body);if(!Number.isInteger(body.version)||body.version<0)throw Object.assign(new Error('Versión SMTP inválida'),{status:400});
 const saved=await row(companyId);
 const password=body.password?seal(body.password):saved?.PASSWORD_ENCRYPTED||null;
 if(v.SMTP_USER&&!password)throw Object.assign(new Error('Ingresá la contraseña SMTP.'),{status:400});
 const {getPool,sql}=require('../db/pool'),pool=await getPool();
 const result=await pool.request().input('company',sql.Int,companyId).input('version',sql.Int,body.version).input('settings',sql.NVarChar(sql.MAX),JSON.stringify(v)).input('password',sql.NVarChar(sql.MAX),v.SMTP_USER?password:null)
 .query(`SET XACT_ABORT ON; BEGIN TRANSACTION;
 IF @version=0 AND NOT EXISTS(SELECT ID_EMPRESA FROM dbo.COMPANY_SMTP_SETTINGS WITH(UPDLOCK,HOLDLOCK) WHERE ID_EMPRESA=@company)
 BEGIN INSERT dbo.COMPANY_SMTP_SETTINGS(ID_EMPRESA,SETTINGS,PASSWORD_ENCRYPTED) VALUES(@company,@settings,@password); SELECT 1 AS SAVED; END
 ELSE BEGIN UPDATE dbo.COMPANY_SMTP_SETTINGS SET SETTINGS=@settings,PASSWORD_ENCRYPTED=@password,VERSION=VERSION+1,UPDATED_AT=SYSDATETIME() WHERE ID_EMPRESA=@company AND VERSION=@version; SELECT @@ROWCOUNT AS SAVED; END
 COMMIT;`);
 if(!result.recordset[0]?.SAVED)throw Object.assign(new Error('La configuración cambió. Volvé a abrirla.'),{status:409});
 return publicSettings(companyId);
}
module.exports={settings,publicSettings,save,validate,seal,unseal};
