export const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const literalSearch = value => new RegExp(escapeRegex(value), 'i');
export const exactSearch = value => new RegExp('^' + escapeRegex(value) + '$', 'i');
export const listSort = value => {
  const direction = value.startsWith('-') ? -1 : 1;
  return { [value.replace(/^-/, '')]: direction, _id: direction };
};
export function catalogRecord(doc) {
  const value = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  const { _id, ...data } = value;
  delete data.__v;
  delete data.allocationVersion;
  delete data.singleton;
  return { id: String(_id), ...data };
}
export const publicSetting = row => Object.fromEntries(
  ['businessName','phone','email','address','socialLinks','salesTaxPercent','advancePercent','cancellationPolicy','paymentInstructions']
    .map(key => [key,row[key]])
);
