import { addOfficialSiteSchema } from '@rajyarank/contracts';
import { asksExamFact, isOfficial, siteFor, withSources, type AnswerParts } from './official-lookup';

const SITES = [
  { domain: 'bpsc.bihar.gov.in', nameHi: 'बिहार लोक सेवा आयोग', nameEn: 'Bihar Public Service Commission (BPSC)' },
  { domain: 'psc.wb.gov.in', nameHi: 'पश्चिम बंगाल लोक सेवा आयोग', nameEn: 'West Bengal Public Service Commission (WBPSC)' },
  { domain: 'upsc.gov.in', nameHi: 'संघ लोक सेवा आयोग', nameEn: 'Union Public Service Commission (UPSC)' },
];
const answer = (o: Partial<AnswerParts>) =>
  withSources({ reply: '', question: 'What is the BPSC exam fee?', earlier: [], lookedUp: true, cited: [], found: [], notices: [], sites: SITES, examName: '', now: new Date('2026-12-24T20:00:00Z'), ...o });

it.each([
  'When is the BPSC prelims exam?', 'What is the last date to fill the SSC form?', 'Exam fee for UPSC?', 'NDA age limit?', 'Am I eligible for the IBPS PO exam?', 'BPSC ka form kab aayega',
  'बीपीएससी परीक्षा कब होगी?', 'फॉर्म की फीस कितनी है?', 'दरोगा भर्ती में आयु सीमा क्या है?', 'बोर्ड परीक्षा की तारीख बताइए',
])('asks an exam fact: %s', (q) => expect(asksExamFact(q, false)).toBe(true));

it.each([
  'When is the best time to study for the exam?', 'I have an exam, when should I start revising?', 'Give me 5 tips for the exam', 'What is the age limit for the President of India?',
  'A school fee rose from ₹400 to ₹500. What percent?', 'When did the Battle of Plassey happen?', 'प्रतिशत कैसे निकालें?', '1857 का विद्रोह कब हुआ?',
])('is an ordinary question: %s', (q) => expect(asksExamFact(q, false)).toBe(false));

it.each(['The exam is on 5 May 2027.', 'It is in February 2027.', 'It starts on 12/03/2027.', 'The fee is 600.', 'You pay Rs. 150.', 'There are 1200 posts.', 'The maximum age is 37.', 'परीक्षा ५ मई को है।', 'शुल्क 600 है।', 'कुल 1200 पद हैं।'])(
  'does not pass on an unsourced fact: %s',
  (reply) => expect(answer({ reply })).toMatch(/This isn’t in the notice|यह जानकारी RajyaRank के नोटिस में नहीं है/),
);

it.each(['I couldn’t find it for BPSC 2027.', 'Practise 5 marks questions and the last 5 years’ papers.', 'Revise for 7 days.', 'Answer all 20 market questions.'])('keeps a reply without one, and adds the site: %s', (reply) => {
  const out = answer({ reply });
  expect(out.startsWith(reply)).toBe(true);
  expect(out).toContain('https://bpsc.bihar.gov.in/');
});

it('leaves an ordinary answer alone, whatever numbers it has', () => {
  const reply = 'India became a republic on 26 January 1950.';
  expect(answer({ reply, question: 'When did India become a republic?', lookedUp: false })).toBe(reply);
});

it('names a notice with the day RajyaRank checked it, in Indian time and in Hindi', () => {
  const notices = [{ title: 'BPSC 71st', url: 'https://bpsc.bihar.gov.in/a.pdf', checkedAt: '2026-12-20T20:00:00Z' }];
  expect(answer({ reply: 'The fee is ₹600.', notices })).toBe('The fee is ₹600.\n\nSources:\n- RajyaRank notice, BPSC 71st: https://bpsc.bihar.gov.in/a.pdf (checked by RajyaRank on 21 Dec 2026)');
  expect(answer({ reply: 'शुल्क ₹600 है।', notices })).toMatch(/स्रोत:\n- RajyaRank नोटिस, BPSC 71st: https:\S+ \(RajyaRank ने 21 दिसंबर 2026 को जाँचा\)/);
});

it('lets a fact be repeated with the link it was given earlier in the chat', () => {
  const reply = 'As before, ₹600: https://bpsc.bihar.gov.in/a.pdf';
  expect(answer({ reply, earlier: ['The fee is ₹600. https://bpsc.bihar.gov.in/a.pdf'] })).toBe(reply);
  expect(answer({ reply })).toContain('This isn’t in the notice');
});

it('links the pages it found when none says the fact', () => {
  expect(answer({ reply: 'The fee is ₹600.', found: [{ title: 'BPSC home', url: 'https://bpsc.bihar.gov.in/home' }] })).toContain('- BPSC home: https://bpsc.bihar.gov.in/home');
});

it('a page title can’t add links or formatting', () => {
  const cited = [{ title: '[Click](https://bad.example) **now**\n# x', url: 'https://upsc.gov.in/a(1).pdf' }];
  const out = answer({ reply: 'See this.', cited });
  expect(out).not.toMatch(/https:\/\/bad|\*\*|\n#|\[Click\]/);
  expect(out).toContain('https://upsc.gov.in/a%281%29.pdf');
});

it('knows an official page from a look-alike', () => {
  const ok = ['https://upsc.gov.in/x', 'https://www.upsc.gov.in', 'http://onlinebpsc.bpsc.bihar.gov.in/'];
  const no = ['https://upsc.gov.in.example.com', 'https://notupsc.gov.in', 'https://gov.in', 'javascript:alert(1)//upsc.gov.in', 'not a link'];
  expect(ok.every((u) => isOfficial(u, SITES))).toBe(true);
  expect(no.some((u) => isOfficial(u, SITES))).toBe(false);
});

it('finds the exam’s own site, or the national portal', () => {
  expect(siteFor(SITES, 'bpsc fee?').domain).toBe('bpsc.bihar.gov.in');
  expect(siteFor(SITES, 'WBPSC form date').domain).toBe('psc.wb.gov.in');
  expect(siteFor(SITES, 'what is the fee', 'UPSC CSE').domain).toBe('upsc.gov.in');
  expect(siteFor(SITES, 'exam date?').domain).toBe('india.gov.in');
});

it('takes a pasted link as a site, and refuses what Claude would reject', () => {
  const domain = (d: string) => addOfficialSiteSchema.safeParse({ domain: d, nameHi: 'नाम', nameEn: 'Name' });
  expect(domain(' https://WWW.UPSC.gov.in/exams?x=1 ').data?.domain).toBe('upsc.gov.in');
  for (const bad of ['', 'upsc', '*.gov.in', 'upsc.gоv.in', '10.0.0.1', 'a b.in', 'upsc..in', 'upsc.gov.in:8080']) expect(domain(bad).success).toBe(false);
});
