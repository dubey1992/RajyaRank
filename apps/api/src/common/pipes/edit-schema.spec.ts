import {
  editSchema,
  upsertAiCreditPackSchema,
  upsertBlogPostSchema,
  upsertConceptSchema,
  upsertCurrentAffairSchema,
  upsertFaqSchema,
  upsertOfficialNoticeSchema,
  upsertStudentPlanSchema,
  upsertStudyContentTeaserSchema,
  upsertSubscriptionPlanSchema,
  upsertTestimonialSchema,
} from '@rajyarank/contracts';

describe('editSchema', () => {
  // Zod 4's own partial() would return the defaults here, and the save would
  // then unpublish, reorder or re-price a row the person never touched.
  it.each([
    ['AI credit pack', upsertAiCreditPackSchema],
    ['blog post', upsertBlogPostSchema],
    ['concept', upsertConceptSchema],
    ['current affair', upsertCurrentAffairSchema],
    ['FAQ', upsertFaqSchema],
    ['official notice', upsertOfficialNoticeSchema],
    ['student plan', upsertStudentPlanSchema],
    ['study content teaser', upsertStudyContentTeaserSchema],
    ['subscription plan', upsertSubscriptionPlanSchema],
    ['testimonial', upsertTestimonialSchema],
  ])('leaves out what an edit to a %s left out', (_name, form) => {
    expect(editSchema(form as typeof upsertFaqSchema).parse({})).toEqual({});
  });

  it('keeps what was sent and still checks it', () => {
    expect(editSchema(upsertFaqSchema).parse({ published: false })).toEqual({ published: false });
    expect(editSchema(upsertFaqSchema).safeParse({ sequence: -1 }).success).toBe(false);
  });

  it('words a missing or empty field plainly', () => {
    const issues = upsertFaqSchema.safeParse({ questionHi: '' }).error!.issues;
    expect(issues.find((i) => i.path[0] === 'questionHi')?.message).toBe('String must contain at least 1 character(s)');
    expect(issues.find((i) => i.path[0] === 'questionEn')?.message).toBe('Required');
  });
});
