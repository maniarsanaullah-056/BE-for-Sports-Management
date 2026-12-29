import { Router } from 'express';
import multer from 'multer';
import { ApiError, ok } from '../utils/http.js';
import { checkImage } from '../services/uploads.js';
export function uploadsRouter(uploader, catalogService) {
  const router=Router();
  const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1,fields:0,parts:2}}).single('image');
  router.post('/uploads',(req,res,next)=>upload(req,res,error=>{
    if(error instanceof multer.MulterError) return next(new ApiError(400,'INVALID_IMAGE','Upload one image, at most 5 MB.'));
    if(error) return next(new ApiError(400,'INVALID_IMAGE','Invalid multipart image upload.'));
    next();
  }),async(req,res)=>{
    checkImage(req.file);
    const saved=await uploader.upload(req.file);
    try { await catalogService.audit(req.admin._id,'catalog.image_uploaded','Image'); }
    catch(error) { await uploader.remove(saved.publicId).catch(()=>{}); throw error; }
    return ok(res,{url:saved.url,publicId:saved.publicId},201);
  });
  return router;
}
