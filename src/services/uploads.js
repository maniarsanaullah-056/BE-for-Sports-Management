import { v2 as cloudinary } from 'cloudinary';
import { ApiError } from '../utils/http.js';
const signatures = {
  'image/jpeg': b => b.length >= 4 && b[0]===255 && b[1]===216 && b[2]===255,
  'image/png': b => b.length >= 8 && b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),
  'image/webp': b => b.length >= 12 && b.toString('ascii',0,4)==='RIFF' && b.toString('ascii',8,12)==='WEBP',
};
export function checkImage(file) {
  if (!file || !signatures[file.mimetype] || !signatures[file.mimetype](file.buffer))
    throw new ApiError(400,'INVALID_IMAGE','Upload a valid JPEG, PNG or WebP image.');
}
export function createUploader(env = process.env) {
  const configured = ['CLOUDINARY_CLOUD_NAME','CLOUDINARY_API_KEY','CLOUDINARY_API_SECRET'].every(key=>env[key]);
  if(configured) cloudinary.config({ cloud_name:env.CLOUDINARY_CLOUD_NAME,api_key:env.CLOUDINARY_API_KEY,
    api_secret:env.CLOUDINARY_API_SECRET,secure:true });
  return {
    async upload(file) {
      if(!configured) throw new ApiError(503,'UPLOAD_UNAVAILABLE','Image storage is not configured.');
      const result=await new Promise((resolve,reject)=>{
        cloudinary.uploader.upload_stream({folder:'sports-management',resource_type:'image',
          allowed_formats:['jpg','jpeg','png','webp'],timeout:30000},(error,value)=>error?reject(error):resolve(value)).end(file.buffer);
      }).catch(()=>{throw new ApiError(502,'UPLOAD_FAILED','Image storage could not accept this image.');});
      return { url:result.secure_url, publicId:result.public_id };
    },
    async remove(publicId) { if(configured) await cloudinary.uploader.destroy(publicId,{resource_type:'image'}); },
  };
}
