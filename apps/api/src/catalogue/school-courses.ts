import type { Prisma } from '@prisma/client';

/** School classes (CBSE Class 3 and so on) belong to self-learning, which
 *  offers a class only once it has enough questions. They aren't sold and
 *  aren't government exams, so every public course or exam list adds these. */
export const NOT_SCHOOL_COURSE = { classLevel: null } satisfies Prisma.CourseWhereInput;
export const NOT_SCHOOL_EXAM = { courses: { none: { classLevel: { not: null } } } } satisfies Prisma.ExamWhereInput;
