import {
  STUDENT_MENU_STARTING_GRID,
  studentAgeGroup,
  studentBottomTabs,
  studentFooterLinks,
  studentMenu,
  studentMenuGroupsWithoutLearning,
  studentMenuVisibleKeys,
  studentNavGroups,
} from '@rajyarank/contracts';

it('shows tests and batches to an institute’s student only', () => {
  expect(studentMenu({ orgId: 'org-1' })).toEqual({ tests: true, myBatch: true });
  for (const me of [{ orgId: null }, {}, null]) expect(studentMenu(me)).toEqual({ tests: false, myBatch: false });
});

// RV-01: the side menu's four grouped sections and the switch matrix.
describe('studentNavGroups (RV-01)', () => {
  it('hides Tests and My batch for an independent student, shows both for an institute student', () => {
    const independent = studentNavGroups({ tests: false, myBatch: false }, []);
    const independentHrefs = independent.flatMap((g) => g.items.map((i) => i.href));
    expect(independentHrefs).not.toContain('/tests');
    expect(independentHrefs).not.toContain('/my-batch');

    const institute = studentNavGroups({ tests: true, myBatch: true }, []);
    const instituteHrefs = institute.flatMap((g) => g.items.map((i) => i.href));
    expect(instituteHrefs).toContain('/tests');
    expect(instituteHrefs).toContain('/my-batch');
  });

  it('hides a paused feature’s item and nothing else', () => {
    const on = studentNavGroups({ tests: false, myBatch: false }, []);
    const myTutorOn = on.find((g) => g.key === 'ask')!.items.some((i) => i.href === '/tutor');
    expect(myTutorOn).toBe(true);

    const off = studentNavGroups({ tests: false, myBatch: false }, ['student_tutor', 'my_subjects']);
    const askGroup = off.find((g) => g.key === 'ask');
    expect(askGroup?.items.some((i) => i.href === '/tutor')).toBe(false);
    expect(askGroup?.items.some((i) => i.href === '/doubts')).toBe(true);
    const learnGroup = off.find((g) => g.key === 'learn');
    expect(learnGroup?.items.some((i) => i.href === '/my-subjects')).toBe(false);
    expect(learnGroup?.items.some((i) => i.href === '/study-plan')).toBe(true);
  });

  it('produces exactly the four named groups, each non-empty, in Learn/Practice/Ask/Updates order', () => {
    const groups = studentNavGroups({ tests: true, myBatch: true }, []);
    expect(groups.map((g) => g.key)).toEqual(['learn', 'practice', 'ask', 'updates']);
    for (const g of groups) expect(g.items.length).toBeGreaterThan(0);
  });

  it('never puts an institute-only item in the menu for an independent student even with every switch on', () => {
    const groups = studentNavGroups({ tests: false, myBatch: false }, []);
    const hrefs = groups.flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs).not.toContain('/tests');
    expect(hrefs).not.toContain('/my-batch');
  });
});

it('always has exactly four footer links, none feature- or institute-gated (RV-01)', () => {
  expect(studentFooterLinks().map((l) => l.href)).toEqual(['/account#my-plan', '/account', '/support', '/explore']);
});

it('has five bottom tabs, in a fixed order, while there is no age-group grid (RV-01)', () => {
  expect(studentBottomTabs(studentMenu(null)).map((t) => t.key)).toEqual(['home', 'learn', 'tutor', 'practice', 'me']);
});

it('drops a bottom tab only when the grid leaves nothing behind it (RV-09)', () => {
  const tabs = (group: 1 | 2 | 3 | 4) => studentBottomTabs(studentMenu(null), studentMenuVisibleKeys(STUDENT_MENU_STARTING_GRID, group)).map((t) => t.key);
  expect(tabs(1)).toEqual(['home', 'learn', 'tutor', 'me']);
  for (const group of [2, 3, 4] as const) expect(tabs(group)).toEqual(['home', 'learn', 'tutor', 'practice', 'me']);
  // Tests alone fills Practice for an institute's student only.
  expect(studentBottomTabs(studentMenu({ orgId: 'org-1' }), ['my-subjects', 'tests']).map((t) => t.key)).toEqual(['home', 'learn', 'practice', 'me']);
  expect(studentBottomTabs(studentMenu(null), ['my-subjects', 'tests']).map((t) => t.key)).toEqual(['home', 'learn', 'me']);
});

it("the Learn tab opens the combined phone tabs page, not My subjects directly (RV-04)", () => {
  expect(studentBottomTabs(studentMenu(null)).find((t) => t.key === 'learn')?.href).toBe('/learn');
});

// RV-09: the age-group grid.
describe('studentAgeGroup (RV-09)', () => {
  it('puts Nursery-UKG in group 1', () => {
    for (const classLevel of ['NURSERY', 'LKG', 'UKG']) expect(studentAgeGroup({ classLevel })).toBe(1);
  });

  it('puts Classes 1-10 in group 2, even with a target exam', () => {
    expect(studentAgeGroup({ classLevel: '6' })).toBe(2);
    expect(studentAgeGroup({ classLevel: '6', targetExamId: 'exam-1' })).toBe(2);
  });

  it('puts Classes 11-12 in group 3, unless they also have a target exam', () => {
    expect(studentAgeGroup({ classLevel: '11' })).toBe(3);
    expect(studentAgeGroup({ classLevel: '12' })).toBe(3);
    expect(studentAgeGroup({ classLevel: '11', targetExamId: 'exam-1' })).toBe(4);
    expect(studentAgeGroup({ classLevel: '12', customExamName: 'My own exam' })).toBe(4);
  });

  it('puts a student with neither class nor exam, or COLLEGE, in group 4', () => {
    expect(studentAgeGroup({})).toBe(4);
    expect(studentAgeGroup({ classLevel: null, targetExamId: null, customExamName: null })).toBe(4);
    expect(studentAgeGroup({ classLevel: 'COLLEGE' })).toBe(4);
  });
});

describe('studentMenuVisibleKeys and the starting grid (RV-09)', () => {
  it('gives group 4 every item', () => {
    expect(studentMenuVisibleKeys(STUDENT_MENU_STARTING_GRID, 4)).toHaveLength(15);
  });

  it('gives group 1 only Learn and the tutor, never the government-exam items', () => {
    const keys = studentMenuVisibleKeys(STUDENT_MENU_STARTING_GRID, 1);
    expect(keys.sort()).toEqual(['live-classes', 'my-courses', 'my-subjects', 'study-plan', 'tutor'].sort());
  });

  it('hides exam notices, previous year papers and current affairs for groups 2 and 3', () => {
    for (const group of [2, 3] as const) {
      const keys = studentMenuVisibleKeys(STUDENT_MENU_STARTING_GRID, group);
      expect(keys).not.toContain('exam-notices');
      expect(keys).not.toContain('pyq');
      expect(keys).not.toContain('current-affairs');
      expect(keys).toContain('my-quizzes');
    }
  });

  it('names the groups a grid leaves with nothing to learn from', () => {
    expect(studentMenuGroupsWithoutLearning(STUDENT_MENU_STARTING_GRID)).toEqual([]);
    expect(studentMenuGroupsWithoutLearning({ ...STUDENT_MENU_STARTING_GRID, pyq: [] })).toEqual([]);
    // Group 3 keeps the tutor, tests and My plan here, but nothing from Learn.
    const learn = { 'my-subjects': [1, 2, 4], 'study-plan': [1, 2, 4], 'my-courses': [1, 2, 4], 'live-classes': [1, 2, 4] } as const;
    expect(studentMenuGroupsWithoutLearning({ ...STUDENT_MENU_STARTING_GRID, ...learn })).toEqual([3]);
  });
});

describe('studentNavGroups/studentFooterLinks with an age-group grid (RV-09)', () => {
  it('hides an item the grid excludes, on top of the institute rule', () => {
    const institute = studentMenu({ orgId: 'org-1' });
    const group2Keys = studentMenuVisibleKeys(STUDENT_MENU_STARTING_GRID, 2);
    const groups = studentNavGroups(institute, [], group2Keys);
    const hrefs = groups.flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs).toContain('/tests'); // institute rule still applies independently
    expect(hrefs).toContain('/my-batch'); // group 2's grid includes it too
    expect(hrefs).not.toContain('/pyq'); // the grid hides it for group 2

    // Group 1's grid excludes Tests/My batch itself, even for an institute student.
    const group1Keys = studentMenuVisibleKeys(STUDENT_MENU_STARTING_GRID, 1);
    const group1Hrefs = studentNavGroups(institute, [], group1Keys).flatMap((g) => g.items.map((i) => i.href));
    expect(group1Hrefs).not.toContain('/tests');
    expect(group1Hrefs).not.toContain('/my-batch');
  });

  it('still respects a paused feature switch even when the grid would show the item', () => {
    const group4Keys = studentMenuVisibleKeys(STUDENT_MENU_STARTING_GRID, 4);
    const groups = studentNavGroups({ tests: false, myBatch: false }, ['student_tutor'], group4Keys);
    expect(groups.find((g) => g.key === 'ask')?.items.some((i) => i.href === '/tutor')).toBe(false);
  });

  it('never hides My plan or All features when visibleKeys is undefined (the switch off, or no institute)', () => {
    expect(studentFooterLinks(undefined).map((l) => l.href)).toEqual(['/account#my-plan', '/account', '/support', '/explore']);
  });

  it('can hide My plan and All features for a group that excludes them', () => {
    const links = studentFooterLinks(['tutor']);
    expect(links.map((l) => l.href)).toEqual(['/account', '/support']);
  });
});
