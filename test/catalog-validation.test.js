import { test, expect } from '@jest/globals';
import { catalogSchemas, settingsUpdate, publicLists } from '../src/validators/catalog.js';
import { literalSearch, listSort } from '../src/utils/catalog.js';
import { checkImage } from '../src/services/uploads.js';
const id='0123456789abcdef01234567';
test('money, equipment quantities, query and percentages are strictly validated',()=>{
  const base={name:'Racket',venueId:id,sportId:id,stock:3,rentPrice:150};
  expect(catalogSchemas.equipment.create.safeParse(base).success).toBe(true);
  expect(catalogSchemas.equipment.create.safeParse({...base,rentPrice:150.5}).success).toBe(false);
  expect(catalogSchemas.equipment.create.safeParse({...base,stock:-1}).success).toBe(false);
  expect(settingsUpdate.safeParse({salesTaxPercent:10.25}).success).toBe(true);
  expect(settingsUpdate.safeParse({salesTaxPercent:10.251}).success).toBe(false);
  expect(publicLists.venues.parse({})).toEqual({page:1,limit:20,sort:'-createdAt'});
  expect(publicLists.venues.safeParse({sort:'role'}).success).toBe(false);
});
test('search is literal; sort is stable; spoofed image rejected',()=>{
  expect(literalSearch('.*').test('Cricket')).toBe(false);
  expect(literalSearch('.*').test('.*')).toBe(true);
  expect(listSort('-name')).toEqual({name:-1,_id:-1});
  expect(()=>checkImage({mimetype:'image/png',buffer:Buffer.from('fake')})).toThrow();
});
