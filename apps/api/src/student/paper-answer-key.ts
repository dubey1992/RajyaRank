/** A question number without the words and marks printed around it, so "Q.1",
 *  "1." and "प्रश्न १" are all "1", and "1(a)" is "1a". Two numbers stay apart:
 *  "1.1" is never "11". */
export function plainNumber(printed: string): string {
  const bare = printed
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/^\s*(?:question|ques|que|qno|q|प्रश्न|सवाल)(?![a-z])[\s.:)-]*(?:(?:number|no|संख्या|सं)(?![a-z])[\s.:)-]*)?/u, '');
  const parts = bare.match(/[\p{L}\p{M}]+|\p{N}+/gu) ?? [];
  return parts.reduce((out, part) => (/\p{N}$/u.test(out) && /^\p{N}/u.test(part) ? `${out}.${part}` : out + part), '');
}

/** Pairs an answer key with the paper's own questions. A paper often prints
 *  "Q.1" beside the question and "1" in its key table. The same text always
 *  wins; otherwise the plain numbers are compared, and only when exactly one
 *  question and one key share it, so two sections that both start at 1 are
 *  never mixed up. `keyOnly` is every key with no question of its own. */
export function matchAnswerKey(numbers: string[], answerKey: Record<string, string>): { keyFor: Map<string, string>; keyOnly: string[] } {
  const keyFor = new Map<string, string>();
  const used = new Set<string>();
  for (const n of numbers) {
    if (!Object.hasOwn(answerKey, n)) continue;
    keyFor.set(n, answerKey[n]!);
    used.add(n);
  }
  const group = (list: string[]) => {
    const out = new Map<string, string[]>();
    for (const n of list) {
      const plain = plainNumber(n);
      if (plain) out.set(plain, [...(out.get(plain) ?? []), n]);
    }
    return out;
  };
  const questions = group([...new Set(numbers)]);
  for (const [plain, keys] of group(Object.keys(answerKey))) {
    const [key, question, ...more] = [keys[0]!, ...(questions.get(plain) ?? [])];
    if (keys.length !== 1 || !question || more.length || used.has(key) || keyFor.has(question)) continue;
    keyFor.set(question, answerKey[key]!);
    used.add(key);
  }
  return { keyFor, keyOnly: Object.keys(answerKey).filter((k) => !used.has(k)) };
}
