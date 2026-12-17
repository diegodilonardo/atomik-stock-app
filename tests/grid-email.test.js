const test=require('node:test'),assert=require('node:assert/strict');
const {validateEmail,sendGridEmail}=require('../src/services/grid-email');
test('valida destinatarios y elimina repetidos',()=>{
 assert.deepEqual(validateEmail({emailEnabled:true,emailRecipients:'A@example.com; a@example.com\nb@example.com'}),{enabled:true,recipients:'a@example.com;b@example.com'});
 for(const emailRecipients of ['invalido','a@example.com\r\nBcc: otro@example.com','']){
 assert.throws(()=>validateEmail({emailEnabled:true,emailRecipients}));}
 assert.equal(validateEmail({}).enabled,false);
});
test('SMTP adjunta el archivo generado, usa copia oculta y cierra conexión',async()=>{
 let message,options,closed=false;
 const env={SMTP_HOST:'smtp.example.com',SMTP_FROM:'grillas@example.com',SMTP_USER:'user',SMTP_PASSWORD:'secret'};
 await sendGridEmail({NOMBRE:'Test'},{NAME:'Calzado',EXPORT_PATH:__filename,EMAIL_RECIPIENTS:'a@example.com;b@example.com'},env,opts=>{options=opts;return {sendMail:async m=>{message=m;return {rejected:[]}},close(){closed=true;}};});
 assert.equal(options.requireTLS,true);assert.equal(closed,true);
 assert.deepEqual(message.bcc,['a@example.com','b@example.com']);assert.equal(message.attachments[0].path,__filename);
 assert.equal(message.to,'grillas@example.com');
});
test('errores SMTP no exponen credenciales y el límite impide envío',async()=>{
 const grid={NAME:'Test',EXPORT_PATH:__filename,EMAIL_RECIPIENTS:'a@example.com'},env={SMTP_HOST:'smtp.example.com',SMTP_FROM:'grillas@example.com'};
 await assert.rejects(sendGridEmail({},grid,env,()=>({sendMail:async()=>{throw Error('secret password');},close(){}})),e=>!e.message.includes('secret')&&e.message.includes('No se pudo confirmar'));
 await assert.rejects(sendGridEmail({},grid,{...env,SMTP_MAX_ATTACHMENT_MB:0.000001},()=>{throw Error('No debe conectar');}),/tamaño máximo/);
});
test('contenido personalizado valida límites y conserva valores por defecto',()=>{
 const {validateContent,content}=require('../src/services/grid-email');
 assert.deepEqual(validateContent({emailSubject:' Lista nueva ',emailBody:'Hola\nAdjunto lista.'}),{subject:'Lista nueva',text:'Hola\nAdjunto lista.'});
 assert.throws(()=>validateContent({emailSubject:'Hola\r\nBcc: a@example.com'}));
 assert.throws(()=>validateContent({emailBody:'a'.repeat(20001)}));
 const value=content({NOMBRE:'Empresa'},{NAME:'Calzado',EXPORT_PATH:__filename,EMAIL_SUBJECT:'Nuevo asunto',EMAIL_BODY:'Nuevo mensaje'});
 assert.equal(value.subject,'Nuevo asunto');assert.equal(value.text,'Nuevo mensaje');
});
test('descarga EML como borrador con destinatarios y adjunto sin SMTP',async()=>{
 const {buildGridDraft}=require('../src/services/grid-email');
 const message=await buildGridDraft({NOMBRE:'Empresa'},{NAME:'Calzado',EXPORT_PATH:__filename,EXPORT_STATUS:'SUCCESS',EMAIL_RECIPIENTS:'a@example.com;b@example.com',EMAIL_SUBJECT:'Lista nueva',EMAIL_BODY:'Hola, adjunto lista.'},'remitente@example.com');
 const text=message.toString();
 assert.match(text,/X-Unsent: 1/i);assert.match(text,/Subject: Lista nueva/);
 assert.match(text,/Bcc: a@example.com, b@example.com/);
 assert.match(text,/Content-Disposition: attachment/);
 assert.match(text,/Hola, adjunto lista/);
 await assert.rejects(buildGridDraft({}, {EXPORT_STATUS:'ERROR'}),/Generá/);
});
test('archivo ausente indica regenerar antes de enviar o descargar',async()=>{
 const {buildGridDraft,sendGridEmail}=require('../src/services/grid-email');
 const grid={EXPORT_PATH:require('node:path').join(require('node:os').tmpdir(),require('node:crypto').randomUUID()+'.xlsx'),EXPORT_STATUS:'SUCCESS',EMAIL_RECIPIENTS:'a@example.com'};
 await assert.rejects(buildGridDraft({},grid),e=>e.status===400&&e.message.includes('Generar ahora')&&!e.message.includes('ENOENT'));
 await assert.rejects(sendGridEmail({},grid,{SMTP_HOST:'smtp.example.com',SMTP_FROM:'a@example.com'},()=>{throw Error('No debe conectar');}),/No se encuentra el Excel/);
});
test('puerto 25 con STARTTLS conserva el remitente y la autenticación de la empresa',async()=>{
 const {validate}=require('../src/services/smtp-settings');
 const env=validate({host:'smtp.example.com',port:25,secure:false,from:'test@example.com',user:'test@example.com',maxMb:20});
 let options;
 await sendGridEmail({},{EXPORT_PATH:__filename,EMAIL_RECIPIENTS:'a@example.com'},
  {...env,SMTP_PASSWORD:'test'},config=>{
   options=config;
   return {sendMail:async()=>({rejected:[]}),close(){}};
  });
 assert.equal(options.port,25);
 assert.equal(options.secure,false);
 assert.equal(options.requireTLS,true);
 assert.equal(options.auth.user,env.SMTP_FROM);
});
