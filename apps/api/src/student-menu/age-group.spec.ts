import { ageGroupOf } from './age-group';

const none = { classLevel: null, targetExamId: null, customExamName: null, targetExam: null };
const schoolCourse = (classLevel: number) => ({ targetExamId: 'e1', targetExam: { courses: [{ classLevel }] } });
const governmentExam = { targetExamId: 'e2', targetExam: { courses: [] } };

describe('ageGroupOf (RV-09)', () => {
  it('reads the class from the course of a student who joined before classes were saved', () => {
    expect(ageGroupOf({ ...none, ...schoolCourse(8) })).toBe(2);
    expect(ageGroupOf({ ...none, ...schoolCourse(12) })).toBe(3);
  });

  it("does not take a school class's own course for a government exam", () => {
    expect(ageGroupOf({ ...none, classLevel: '11', ...schoolCourse(11) })).toBe(3);
    expect(ageGroupOf({ ...none, classLevel: '11', ...governmentExam })).toBe(4);
  });

  it('puts an exam with no class, and nothing at all, in group 4', () => {
    expect(ageGroupOf({ ...none, ...governmentExam })).toBe(4);
    expect(ageGroupOf(none)).toBe(4);
  });
});
