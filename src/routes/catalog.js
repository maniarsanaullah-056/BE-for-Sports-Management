import { Router } from 'express';
import { catalogController } from '../controllers/catalog.js';
import { validateBody, validateQuery, validateParams } from '../middlewares/validate.js';
import { adminLists, publicLists, catalogSchemas, idParams, slugParams, settingsUpdate } from '../validators/catalog.js';
export function publicCatalogRouter(service) {
  const router=Router(), controller=catalogController(service);
  router.get('/settings',controller.settings(true));
  for(const type of ['sports','services','venues']) router.get('/'+type,validateQuery(publicLists[type]),controller.list(type,true));
  router.get('/venues/:slug',validateParams(slugParams),controller.venueDetail);
  return router;
}
export function adminCatalogRouter(service) {
  const router=Router(), controller=catalogController(service);
  for(const type of Object.keys(catalogSchemas)) {
    const path='/'+type;
    router.get(path,validateQuery(adminLists[type]),controller.list(type));
    router.get(path+'/:id',validateParams(idParams),controller.detail(type));
    router.post(path,validateBody(catalogSchemas[type].create),controller.create(type));
    router.patch(path+'/:id',validateParams(idParams),validateBody(catalogSchemas[type].update),controller.update(type));
    router.delete(path+'/:id',validateParams(idParams),controller.remove(type));
  }
  router.get('/settings',controller.settings(false));
  router.patch('/settings',validateBody(settingsUpdate),controller.updateSettings);
  return router;
}
