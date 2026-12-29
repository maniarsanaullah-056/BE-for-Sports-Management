import {ok} from '../utils/http.js';
export function reportController(service){
  return {dashboard:async(_req,res)=>ok(res,await service.dashboard()),
    report:async(req,res)=>ok(res,await service.reports(req.validQuery)),
    export:async(req,res)=>{
      const data=await service.exportCsv(req.validQuery);
      return res.type('text/csv').attachment('sports-'+req.validQuery.type+'.csv').send(data);
    }};
}
