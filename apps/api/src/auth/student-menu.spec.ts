import { studentMenu } from '@rajyarank/contracts';

it('shows tests and batches to an institute’s student only', () => {
  expect(studentMenu({ orgId: 'org-1' })).toEqual({ tests: true, myBatch: true });
  for (const me of [{ orgId: null }, {}, null]) expect(studentMenu(me)).toEqual({ tests: false, myBatch: false });
});
