import { STUDENT_MENU_ITEM_KEYS, STUDENT_MENU_STARTING_GRID } from '@rajyarank/contracts';
import { StudentMenuGridService, STUDENT_MENU_GRID_CACHE_MS } from './student-menu.service';

function build(row: { grid: unknown; updatedByUserId: string | null; updatedAt: Date } | null = null) {
  let stored = row;
  const prisma = {
    studentMenuGrid: {
      findUnique: jest.fn(async () => stored),
      upsert: jest.fn(async ({ create }) => {
        stored = { grid: create.grid, updatedByUserId: create.updatedByUserId, updatedAt: new Date() };
        return stored;
      }),
    },
    user: { findUnique: jest.fn().mockResolvedValue({ displayName: 'Admin' }) },
  };
  const audit = { record: jest.fn() };
  return { service: new StudentMenuGridService(prisma as never, audit as never), prisma, audit };
}

describe('StudentMenuGridService (RV-09)', () => {
  const admin = { userId: 'admin', kind: 'STAFF', orgId: null } as never;
  afterEach(() => jest.useRealTimers());

  it('falls back to the starting grid when nothing is saved yet', async () => {
    const { service } = build();
    expect(await service.visibleKeysFor(4)).toHaveLength(STUDENT_MENU_ITEM_KEYS.length);
    expect(await service.visibleKeysFor(1)).not.toContain('pyq');
  });

  it('saves, applies at once on this copy, and audits before and after', async () => {
    const { service, audit } = build();
    const next = { ...STUDENT_MENU_STARTING_GRID, pyq: [1, 2, 3, 4] as const };
    const view = await service.update(admin, next);
    expect(view.grid.pyq).toEqual([1, 2, 3, 4]);
    expect(await service.visibleKeysFor(1)).toContain('pyq');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'student_menu_grid.updated', targetId: 'default', before: expect.objectContaining({ pyq: [4] }), after: expect.objectContaining({ pyq: [1, 2, 3, 4] }) }),
    );
  });

  it('refuses a grid that would leave a group with nothing to learn from', async () => {
    const { service, prisma } = build();
    const emptyGroup1 = Object.fromEntries(STUDENT_MENU_ITEM_KEYS.map((k) => [k, STUDENT_MENU_STARTING_GRID[k].filter((g) => g !== 1)]));
    await expect(service.update(admin, emptyGroup1 as never)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(prisma.studentMenuGrid.upsert).not.toHaveBeenCalled();
  });

  it('an item added after the grid was saved keeps its starting setting', async () => {
    const { tutor: _tutor, ...older } = { ...STUDENT_MENU_STARTING_GRID, pyq: [1] };
    const { service } = build({ grid: older, updatedByUserId: null, updatedAt: new Date() });
    expect(await service.visibleKeysFor(1)).toEqual(expect.arrayContaining(['pyq', 'tutor']));
  });

  it('refuses a malformed grid missing a key', async () => {
    const { service } = build();
    const { pyq: _pyq, ...missingPyq } = STUDENT_MENU_STARTING_GRID;
    await expect(service.update(admin, missingPyq as never)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('reset() restores the starting grid and is itself audited', async () => {
    const { service, audit } = build();
    await service.update(admin, { ...STUDENT_MENU_STARTING_GRID, pyq: [1, 2, 3, 4] as const });
    const view = await service.reset(admin);
    expect(view.grid).toEqual(STUDENT_MENU_STARTING_GRID);
    expect(audit.record).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'student_menu_grid.updated' }));
  });

  it('reads once per window, then notices a change made by another copy of the API', async () => {
    jest.useFakeTimers();
    const { service, prisma } = build();
    await Promise.all([service.visibleKeysFor(1), service.visibleKeysFor(2)]);
    expect(prisma.studentMenuGrid.findUnique).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(STUDENT_MENU_GRID_CACHE_MS);
    await service.visibleKeysFor(1);
    expect(prisma.studentMenuGrid.findUnique).toHaveBeenCalledTimes(2);
  });

  it('a database failure keeps the last known grid', async () => {
    jest.useFakeTimers();
    const { service, prisma } = build();
    expect(await service.visibleKeysFor(1)).not.toContain('pyq');
    prisma.studentMenuGrid.findUnique.mockRejectedValue(new Error('down'));
    jest.advanceTimersByTime(STUDENT_MENU_GRID_CACHE_MS);
    expect(await service.visibleKeysFor(1)).not.toContain('pyq');
  });
});
