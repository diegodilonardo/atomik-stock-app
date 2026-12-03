const router=require('express').Router();
const service=require('../services/smtp-settings');
router.use((req,res,next)=>req.user.isSuperAdmin?next():res.status(403).json({error:'Solo el superadministrador puede configurar el correo.'}));
router.get('/',async(req,res,next)=>{try{res.json(await service.publicSettings(req.company.ID_EMPRESA));}catch(e){next(e);}});
router.put('/',async(req,res,next)=>{try{res.json(await service.save(req.body,req.company.ID_EMPRESA));}catch(e){next(e);}});
module.exports=router;
