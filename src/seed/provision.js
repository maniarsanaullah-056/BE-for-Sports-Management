import bcrypt from 'bcrypt';
import {seedAdminSchema} from '../validators/auth.js';
export async function provisionAdmin(Admin,config,env=process.env){
  const parsed=seedAdminSchema.safeParse({email:env.ADMIN_EMAIL,name:env.ADMIN_NAME,password:env.ADMIN_PASSWORD});
  if(!parsed.success)throw new Error('Set valid ADMIN_EMAIL, ADMIN_NAME and ADMIN_PASSWORD (12 characters, maximum 72 bytes).');
  const v=parsed.data,passwordHash=await bcrypt.hash(v.password,config.bcryptRounds);
  try{
    const r=await Admin.updateOne({singleton:'admin'},{$setOnInsert:{singleton:'admin',email:v.email,name:v.name,passwordHash,tokenVersion:0}},{upsert:true});
    return Boolean(r.upsertedCount);
  }catch(error){if(error.code===11000&&await Admin.exists({singleton:'admin'}))return false;throw error;}
}
