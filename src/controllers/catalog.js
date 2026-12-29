import { ok } from '../utils/http.js';
export function catalogController(service) {
  return {
    list: (type, publicOnly = false) => async (req,res) => {
      const result=await service.list(type,req.validQuery,publicOnly);
      return ok(res,result.data,200,result.meta);
    },
    detail: type => async (req,res) => ok(res,await service.detail(type,req.validParams.id)),
    venueDetail: async (req,res) => ok(res,await service.venueDetail(req.validParams.slug)),
    create: type => async (req,res) => ok(res,await service.mutate(type,null,req.input,req.admin._id,'create'),201),
    update: type => async (req,res) => ok(res,await service.mutate(type,req.validParams.id,req.input,req.admin._id,'update')),
    remove: type => async (req,res) => ok(res,await service.mutate(type,req.validParams.id,{},req.admin._id,'delete')),
    settings: publicOnly => async (_req,res) => ok(res,await service.settings(publicOnly)),
    updateSettings: async (req,res) => ok(res,await service.updateSettings(req.input,req.admin._id)),
  };
}
