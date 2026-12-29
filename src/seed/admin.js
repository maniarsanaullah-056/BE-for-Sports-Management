import {readConfig} from '../config/env.js';
import {connectDatabase} from '../config/database.js';
import {initModels} from '../models/index.js';
import {provisionAdmin} from './provision.js';

async function main(){
  const config=readConfig(),db=await connectDatabase(config);
  try{
    const {Admin}=await initModels(db);
    console.log(await provisionAdmin(Admin,config)?'Admin created.':'Admin already exists. Existing credentials were not changed.');
  }finally{await db.close();}
}
main().catch(error=>{console.error(error.message.startsWith('Set valid ADMIN')?error.message:'Admin provisioning failed. Check environment and database configuration.');process.exitCode=1;});
