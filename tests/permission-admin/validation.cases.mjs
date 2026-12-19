export const maxId = '9223372036854775807';
export const invalidTextIds = Object.freeze([
  '0', '-1', '01', '0001', 'abc', 'not-a-bigint', '1.5', '1e3', '1E3',
  ' 1', '1 ', '1\n', '1\r', '\t1', '1\t', '1\u00a0', '1\u2028', '+1',
  '9223372036854775808', '999999999999999999999999999999999999', '',
]);
export const invalidJsonIds = Object.freeze([...invalidTextIds, null, false, true, 0, 1, 1.5, [], {}]);
export const validIds = Object.freeze(['1', '13', '9007199254740993', maxId]);
export const grantInput = (field, value) => field === 'departmentId'
  ? { userRoleId: '1', permission: 'asset.qr.read', scope: 'DEPARTMENT', departmentId: value }
  : { userRoleId: '1', permission: 'asset.qr.read', scope: 'LOCATION', locationId: '1', [field]: value };
