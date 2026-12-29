import { studentBottomTabs, studentFooterLinks, studentMenu, studentNavGroups } from '@rajyarank/contracts';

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

it('always has exactly five bottom tabs, in a fixed order, regardless of switches (RV-01)', () => {
  expect(studentBottomTabs().map((t) => t.key)).toEqual(['home', 'learn', 'tutor', 'practice', 'me']);
});

it("the Learn tab opens the combined phone tabs page, not My subjects directly (RV-04)", () => {
  expect(studentBottomTabs().find((t) => t.key === 'learn')?.href).toBe('/learn');
});
