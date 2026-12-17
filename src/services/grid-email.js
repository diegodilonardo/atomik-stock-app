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
function validateContent(body){
 const subject=body.emailSubject??'',text=body.emailBody??'';
 if(typeof subject!=='string'||subject.length>250||/[\r\n]/.test(subject)||typeof text!=='string'||text.length>20000)throw Object.assign(new Error('El asunto admite 250 caracteres sin saltos de línea y el cuerpo hasta 20000 caracteres.'),{status:400});
 return {subject:subject.trim(),text};
}
function attachments(grid){
 const {files,emailFormat}=require('./grid-files');
 const format=emailFormat(grid.EXPORT_FORMAT,grid.EMAIL_FORMAT);
 return files({...grid,EXPORT_FORMAT:format}).map(file=>({
  filename:grid.EXPORT_FILE_AT?path.win32.basename(file):require('./grid-files').attachmentName(file,grid.EXPORT_FINISHED_AT),path:file,
  contentType:file.endsWith('.pdf')?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
 }));
}
async function totalSize(grid){
 const stats=await Promise.all(attachments(grid).map(a=>attachmentStat(a.path)));
 return stats.reduce((sum,stat)=>sum+stat.size,0);
}
function content(company,grid){
 return {subject:grid.EMAIL_SUBJECT?.trim()||('Grilla '+company.NOMBRE+' — '+grid.NAME).replace(/[\r\n]/g,' '),
 text:grid.EMAIL_BODY||'Se adjunta la grilla '+grid.NAME+' de '+company.NOMBRE+', generada automáticamente con el stock vigente.',
 attachments:attachments(grid)};
}
async function attachmentStat(file){
 try{
  const stat=await fs.stat(file);
  if(!stat.isFile())throw Object.assign(new Error('La ruta de la grilla no corresponde a un archivo. Revisá la carpeta de destino y presioná Generar ahora.'),{status:400});
  return stat;
 }catch(error){
  if(error.code==='ENOENT')throw Object.assign(new Error((file.endsWith('.pdf')?'No se encuentra el PDF':'No se encuentra el Excel')+' en la carpeta de destino. Puede haberse movido, eliminado o no estar disponible la carpeta de red. Presioná Generar ahora y, cuando termine correctamente, volvé a enviar o descargar el correo.'),{status:400});
  if(['EACCES','EPERM'].includes(error.code))throw Object.assign(new Error('El servicio no tiene permiso para leer el archivo. Revisá el acceso a la carpeta de destino de la cuenta que ejecuta StockGrillasApp.'),{status:400});
  throw error;
 }
}
async function buildGridDraft(company,grid,from){
 if(!grid.EXPORT_PATH||grid.EXPORT_STATUS!=='SUCCESS')throw Object.assign(new Error('Generá correctamente la grilla antes de descargar el correo.'),{status:400});
 const size=await totalSize(grid);if(size>100*1024*1024)throw Object.assign(new Error('El total de adjuntos supera los 100 MB permitidos para descargar el correo.'),{status:400});
 const transport=require('nodemailer').createTransport({streamTransport:true,buffer:true,newline:'windows'});
 try{const result=await transport.sendMail({...content(company,grid),...(from?{from}:{}),bcc:recipients(grid.EMAIL_RECIPIENTS),headers:{'X-Unsent':'1'}});return result.message;}finally{transport.close();}
}
async function sendGridEmail(company,grid,env=process.env,createTransport=require('nodemailer').createTransport){
 const to=recipients(grid.EMAIL_RECIPIENTS);
 if(!to.length)throw new Error('La grilla no tiene destinatarios válidos.');
 const from=recipients(env.SMTP_FROM);
 const port=Number(env.SMTP_PORT||587);
 if(!env.SMTP_HOST||from.length!==1||!Number.isInteger(port)||port<1||port>65535||Boolean(env.SMTP_USER)!==Boolean(env.SMTP_PASSWORD))throw new Error('Configuración SMTP incompleta. Revisá el remitente y la conexión en el servidor.');
 const maxMb=Number(env.SMTP_MAX_ATTACHMENT_MB||20);
 const size=await totalSize(grid);
 if(!Number.isFinite(maxMb)||maxMb<=0||size>maxMb*1024*1024)throw new Error('El total de adjuntos supera el tamaño máximo configurado para correo.');
 const transport=createTransport({host:env.SMTP_HOST,port,secure:env.SMTP_SECURE==='true',requireTLS:env.SMTP_SECURE!=='true',auth:env.SMTP_USER?{user:env.SMTP_USER,pass:env.SMTP_PASSWORD}:undefined,connectionTimeout:30000,socketTimeout:120000});
 try{
  const result=await transport.sendMail({from:from[0],to:from[0],bcc:to,...content(company,grid)});
  if(result.rejected?.length)throw new Error('PARTIAL');
 }catch(e){
  if(e.message==='PARTIAL')throw new Error('El servidor de correo rechazó uno o más destinatarios. Revisá las direcciones antes de reenviar.');
  throw new Error('No se pudo confirmar el envío. Revisá la configuración SMTP y la recepción antes de reenviar.');
 }finally{transport.close();}
}
module.exports={recipients,validateEmail,sendGridEmail,validateContent,content,buildGridDraft};
