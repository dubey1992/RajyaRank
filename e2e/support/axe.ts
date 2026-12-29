import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** Fails the test with every violation's id, impact and a CSS selector for
 *  one offending node, instead of axe-core's own giant JSON dump — RV-01's
 *  rule is "axe with no new issues" on every rebuilt page. Scoped to
 *  wcag2a/wcag2aa/wcag21a/wcag21aa, the same tags axe-core recommends for an
 *  ordinary compliance check. Pass `include` to check only certain regions
 *  (e.g. a shell rebuilt this PR) and leave an untouched page body's own,
 *  pre-existing issues to whichever PR actually rebuilds that page. For the
 *  same reason, pass `disabledRules` for a finding that traces to a shared,
 *  deliberately-untouched primitive (e.g. @rajyarank/ui's own Button/Alert)
 *  rather than to anything the rebuilding PR actually wrote. */
export async function expectNoAxeViolations(page: Page, include?: string[], disabledRules?: string[]): Promise<void> {
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
  // Each call must get its own array-wrapped selector — axe-core's context.include
  // is an array of *regions*, each itself a one-level CSS-selector path; passing
  // plain strings instead builds ONE multi-level (iframe-drilling) selector, which
  // silently matches nothing useful and leaves the whole page in scope.
  for (const selector of include ?? []) builder = builder.include([selector]);
  if (disabledRules?.length) builder = builder.disableRules(disabledRules);
  const results = await builder.analyze();
  const summary = results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes[0]?.target.join(' ')}`);
  expect(summary, JSON.stringify(results.violations, null, 2)).toEqual([]);
}
