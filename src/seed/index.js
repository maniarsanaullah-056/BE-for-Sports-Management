import {readConfig} from '../config/env.js';
import {connectDatabase} from '../config/database.js';
import {initModels} from '../models/index.js';
import {provisionAdmin} from './provision.js';
import {seedSample} from './sample.js';

async function main(){
  const config=readConfig(),samples=process.argv.includes('--sample');
  if(samples&&config.production)throw new Error('Sample catalog is disabled in production.');
  const db=await connectDatabase(config);
  try{
    const models=await initModels(db);
    console.log(await provisionAdmin(models.Admin,config)?'Admin created.':'Admin already exists. Existing credentials were not changed.');
    if(samples){await seedSample(models);console.log('Sample catalog initialized (existing records preserved).');}
    else console.log('Default settings initialized; no sample catalog inserted.');
  }finally{await db.close();}
}
main().catch(error=>{console.error(error.message.startsWith('Set valid ADMIN')||error.message.startsWith('Sample catalog')?error.message:'Seed failed. Check environment and database configuration.');process.exitCode=1;});
