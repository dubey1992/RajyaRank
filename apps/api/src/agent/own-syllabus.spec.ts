import { classIn, ownSyllabus } from './own-syllabus';

it.each([['Class 8 Science', 8], ['कक्षा 10', 10], ['12th', 12], ['class-3', 3], ['SBI PO', null], ['67th BPSC', null], ['Class 15', null], ['SSC CGL 2026', null]])('%s → %s', (title, level) => {
  expect(classIn(title)).toBe(level);
});

const names = (nameEn: string) => ({ nameEn, nameHi: '' });
const subject = (name: string, n = 6) => ({ ...names(name), chapters: [{ ...names('Unit 1'), topics: Array.from({ length: n }, (_, i) => names(`${name} ${i}`)) }] });
function db(courses: { orgId: string | null; subjects: object[] }[], concepts: object[] = [], exams: object[] = []) {
  return {
    organization: { findUnique: async () => ({ name: 'Asha Academy' }) },
    course: { findMany: async ({ where }: { where: { orgId: string | null } }) => courses.filter((c) => c.orgId === where.orgId) },
    exam: { findMany: async () => exams },
    concept: { findMany: async () => concepts },
  } as never;
}
const alone = { orgId: null } as never;
const member = { orgId: 'org-1' } as never;

it('shows the institute’s class before RajyaRank’s, and names it', async () => {
  const prisma = db([{ orgId: null, subjects: [subject('Maths')] }, { orgId: 'org-1', subjects: [subject('Mathematics')] }]);
  expect(await ownSyllabus(prisma, member, 'Class 8 Maths', null, false)).toMatchObject({ source: 'INSTITUTE', sourceName: 'Asha Academy' });
  expect(await ownSyllabus(prisma, alone, 'Class 8 Maths', null, false)).toMatchObject({ source: 'RAJYARANK', topics: { length: 6 } });
});

it('a suspended institute’s syllabus isn’t shown', async () => {
  const prisma = db([{ orgId: 'org-1', subjects: [subject('Maths')] }]);
  expect(await ownSyllabus(prisma, { orgId: 'org-1', suspendedOrgId: 'org-1' } as never, 'Class 8 Maths', null, false)).toBeNull();
});

it('one subject never stands in for another, for a whole class or for another board', async () => {
  const prisma = db([{ orgId: null, subjects: [subject('Maths')] }]);
  for (const [title, board] of [['Class 8 Science', null], ['Class 8', null], ['Class 8 Maths', 'ICSE']] as const) expect(await ownSyllabus(prisma, alone, title, board, false)).toBeNull();
});

it('turns a concept tree into subjects, chapters and topics', async () => {
  const concept = (id: string, parentConceptId: string | null) => ({ id, parentConceptId, ...names(id) });
  const leaves = ['a', 'b', 'c', 'd', 'e'].map((x) => concept(x, 'Algebra'));
  const exam = { id: 'x', code: 'BPSC_PT', ...names('BPSC Prelims'), orgId: null };
  const prisma = db([], [concept('Maths', null), concept('Algebra', 'Maths'), ...leaves], [exam, { ...exam, id: 'y', code: 'POLICE', nameEn: 'Police' }]);
  const found = await ownSyllabus(prisma, alone, 'BPSC PT', null, false);
  expect(found?.topics[0]).toEqual({ subject: 'Maths', chapter: 'Algebra', name: 'a', minutes: 30 });
  expect(await ownSyllabus(prisma, alone, 'SBI PO', null, false)).toBeNull();
});
