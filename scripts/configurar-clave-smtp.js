const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const dotenv = require('dotenv');

async function configure(file, env, countEncrypted) {
  const original = fs.readFileSync(file, 'utf8');
  const local = dotenv.parse(original);
  if (env.SMTP_ENCRYPTION_KEY !== undefined || local.SMTP_ENCRYPTION_KEY) {
    if ((env.SMTP_ENCRYPTION_KEY ?? local.SMTP_ENCRYPTION_KEY).length < 32)
      throw Error('Hay una clave SMTP corta. Revisala antes de reemplazarla.');
    return 'Ya hay una clave SMTP configurada.';
  }
  if ((env.JWT_SECRET ?? local.JWT_SECRET ?? '').length >= 32)
    return 'El servidor ya tiene una clave compatible. No se hicieron cambios.';
  if (await countEncrypted())
    throw Error('Ya hay contraseñas cifradas. Recuperá la clave original antes de continuar.');
  if (fs.readFileSync(file,'utf8') !== original) throw Error('El archivo .env cambió. Reintentá.');
  const secret = crypto.randomBytes(32).toString('hex');
  fs.appendFileSync(file, '\r\nSMTP_ENCRYPTION_KEY='+secret+'\r\n');
  if (dotenv.parse(fs.readFileSync(file)).SMTP_ENCRYPTION_KEY !== secret)
    throw Error('No se pudo verificar la clave en .env.');
  return 'Clave SMTP creada y verificada. Reiniciá StockGrillasApp.';
}
if (require.main === module) {
  process.chdir(path.resolve(__dirname,'..'));
  configure('.env',process.env,async()=>{
    const pool = await require('../src/db/pool').getPool();
    try {
      const result = await pool.request().query('SELECT COUNT(*) AS total FROM dbo.COMPANY_SMTP_SETTINGS WHERE PASSWORD_ENCRYPTED IS NOT NULL');
      return result.recordset[0].total;
    } finally { await pool.close(); }
  }).then(console.log).catch(error=>{console.error(error.message);process.exitCode=1;});
}
module.exports = {configure};
