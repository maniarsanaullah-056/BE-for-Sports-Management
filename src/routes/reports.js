import {Router} from 'express';
import {reportController} from '../controllers/reports.js';
import {validateQuery} from '../middlewares/validate.js';
import {reportQuery,exportQuery} from '../validators/reports.js';
export function reportsRouter(service){
  const r=Router(),c=reportController(service);
  r.get('/dashboard',c.dashboard);
  r.get('/reports',validateQuery(reportQuery),c.report);
  r.get('/reports/export',validateQuery(exportQuery),c.export);
  return r;
}
