const fs=require('node:fs/promises');
const path=require('node:path');
function recipients(value){
 const list=Array.isArray(value)?value:typeof value==='string'?value.split(/[;,\r\n]+/):[];
 if(list.some(v=>typeof v!=='string'))throw Object.assign(new Error('Destinatarios inválidos'),{status:400});
 const result=[...new Set(list.map(v=>v.trim().toLowerCase()).filter(Boolean))];
 if(result.length>50||result.join(';').length>4000||result.some(v=>v.length>254||! /^[A-Z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9.-]*[A-Z0-9])?\.[A-Z]{2,}$/i.test(v)))throw Object.assign(new Error('Ingresá hasta 50 correos válidos, separados por punto y coma.'),{status:400});
 return result;
}
function validateEmail(body){
 const enabled=body.emailEnabled??false;
 if(typeof enabled!=='boolean')throw Object.assign(new Error('Opción de correo inválida'),{status:400});
 const to=recipients(body.emailRecipients);
 if(enabled&&!to.length)throw Object.assign(new Error('Agregá al menos un destinatario para activar el envío.'),{status:400});
 return {enabled,recipients:to.join(';')};
}
async function sendGridEmail(company,grid,env=process.env,createTransport=require('nodemailer').createTransport){
 const to=recipients(grid.EMAIL_RECIPIENTS);
 if(!to.length)throw new Error('La grilla no tiene destinatarios válidos.');
 const from=recipients(env.SMTP_FROM);
 const port=Number(env.SMTP_PORT||587);
 if(!env.SMTP_HOST||from.length!==1||!Number.isInteger(port)||port<1||port>65535||Boolean(env.SMTP_USER)!==Boolean(env.SMTP_PASSWORD))throw new Error('Configuración SMTP incompleta. Revisá el remitente y la conexión en el servidor.');
 const maxMb=Number(env.SMTP_MAX_ATTACHMENT_MB||20);
 const stat=await fs.stat(grid.EXPORT_PATH);
 if(!Number.isFinite(maxMb)||maxMb<=0||stat.size>maxMb*1024*1024)throw new Error('El Excel supera el tamaño máximo configurado para correo.');
 const transport=createTransport({host:env.SMTP_HOST,port,secure:env.SMTP_SECURE==='true',requireTLS:env.SMTP_SECURE!=='true',auth:env.SMTP_USER?{user:env.SMTP_USER,pass:env.SMTP_PASSWORD}:undefined,connectionTimeout:30000,socketTimeout:120000});
 try{
  const result=await transport.sendMail({from:from[0],to:from[0],bcc:to,subject:('Grilla '+company.NOMBRE+' — '+grid.NAME).replace(/[\r\n]/g,' '),
   text:'Se adjunta la grilla '+grid.NAME+' de '+company.NOMBRE+', generada automáticamente con el stock vigente.',
   attachments:[{filename:path.win32.basename(grid.EXPORT_PATH),path:grid.EXPORT_PATH,contentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}]});
  if(result.rejected?.length)throw new Error('PARTIAL');
 }catch(e){
  if(e.message==='PARTIAL')throw new Error('El servidor de correo rechazó uno o más destinatarios. Revisá las direcciones antes de reenviar.');
  throw new Error('No se pudo confirmar el envío. Revisá la configuración SMTP y la recepción antes de reenviar.');
 }finally{transport.close();}
}
module.exports={recipients,validateEmail,sendGridEmail};
