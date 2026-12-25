import type Anthropic from '@anthropic-ai/sdk';

/** Official look-ups for exam facts (OL-13): Claude's web search kept to the
 *  Super Admin's list of sites, and the sources shown under an answer. */

export interface Page { title: string; url: string }
export interface NoticeSource { title: string; url: string | null; checkedAt: string | null }
export interface Site { domain: string; nameHi: string; nameEn: string }
export interface Search { id: string; query: string | null; pages: Page[]; error: string | null }

export const SEARCHES_PER_REQUEST = 2;
/** Shown when no site on the list fits the question. */
const NATIONAL_PORTAL: Site = { domain: 'india.gov.in', nameHi: 'भारत का राष्ट्रीय पोर्टल', nameEn: 'National Portal of India' };

/** "direct" runs the search by itself. The default runs it inside Claude's
 *  code sandbox, which we don't need and which keeps more data. */
export function searchTool(sites: Site[]): Anthropic.Tool {
  // Newer than this SDK version's types. The SDK sends it unchanged.
  return { type: 'web_search_20260318', name: 'web_search', max_uses: SEARCHES_PER_REQUEST, allowed_domains: sites.map((s) => s.domain), allowed_callers: ['direct'] } as unknown as Anthropic.Tool;
}

export function isOfficial(url: string, sites: Site[]): boolean {
  try {
    const { hostname, protocol } = new URL(url);
    return /^https?:$/.test(protocol) && sites.some((s) => hostname === s.domain || hostname.endsWith(`.${s.domain}`));
  } catch {
    return false;
  }
}

interface AnyBlock {
  type: string;
  id?: string;
  name?: string;
  text?: string;
  tool_use_id?: string;
  input?: { query?: string };
  citations?: { type: string; url?: string; title?: string | null }[] | null;
  content?: { type: string; url?: string; title?: string; error_code?: string }[] | { error_code?: string };
}

/** Takes the answer, the searches and the cited pages out of one response. */
export function readResponse(content: Anthropic.ContentBlock[], sites: Site[]): { text: string; searches: Search[]; queries: Map<string, string>; cited: Page[] } {
  const blocks = content as unknown as AnyBlock[];
  const page = (p: { url?: string; title?: string | null }): Page[] => (p.url && isOfficial(p.url, sites) ? [{ url: p.url, title: p.title ?? '' }] : []);
  const queries = new Map(blocks.flatMap((b) => (b.type === 'server_tool_use' && b.id ? [[b.id, b.input?.query ?? ''] as const] : [])));
  const searches = blocks.flatMap((b): Search[] => {
    if (b.type !== 'web_search_tool_result') return [];
    const id = b.tool_use_id ?? '';
    const found = Array.isArray(b.content) ? b.content : [];
    return [{ id, query: queries.get(id) ?? null, pages: found.flatMap(page), error: Array.isArray(b.content) ? null : (b.content?.error_code ?? 'unavailable') }];
  });
  const lastSearch = blocks.map((b) => b.type).lastIndexOf('web_search_tool_result');
  const texts = blocks.slice(lastSearch + 1).filter((b) => b.type === 'text');
  return {
    // A cited sentence arrives as several text blocks, which join without a
    // break. What was written before a search is only "let me look that up".
    text: texts.map((b) => b.text ?? '').join(lastSearch < 0 ? '\n' : '').trim(),
    searches,
    queries,
    cited: blocks.flatMap((b) => b.citations ?? []).flatMap(page),
  };
}

const EXAM = /\b(exams?|forms?|admit card|application|admission|recruitment|bharti|pariksha|prelims|mains|results?|[a-z]*psc|ssc|ibps|rrb|sbi|rbi|cbse|icse|cisce|nios|neet|jee|cuet|nda|ctet|tet|cgl|chsl|mts|railways?|police|board)\b|परीक्षा|फ़ॉर्म|फ़ॉर्म|फॉर्म|आवेदन|भर्ती|प्रवेश|एडमिशन|बोर्ड|दरोगा|पुलिस|रेलवे/iu;
/** Asks for a date, fee, vacancy or eligibility rule in so many words. */
const FACT = /\b(last date|(exam|form|application|admission|result|admit card|pre|mains)\s+(dates?|fees?|deadline|kab)|dates? (of|for)|deadline|fees?|vacanc(y|ies)|how many (posts|seats)|age limit|eligib\w*|cut-?offs?|kab (hai|hoga|hogi|aayega|aayegi)|tarikh|when (is|are|will) (the )?(\S+ ){0,3}(exam|form|result|prelims|mains|admit card))\b|तारीख|तारीख़|तिथि|कब (है|हैं|होगा|होगी|आएगा|आएगी|निकलेगा|शुरू)|फ़ीस|फ़ीस|फीस|शुल्क|कितने पद|रिक्ति|पात्रता|योग्य हूँ|आयु सीमा|उम्र सीमा|कट.?ऑफ/iu;

/** True when an answer needs an official source. `lookedUp` is a notice or
 *  search look-up in this turn, which already shows it is about an exam. */
export const asksExamFact = (question: string, lookedUp: boolean): boolean => FACT.test(question) && (lookedUp || EXAM.test(question));

const MONTH = '(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?|जनवरी|फरवरी|फ़रवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|सितम्बर|अक्टूबर|अक्तूबर|नवंबर|नवम्बर|दिसंबर|दिसम्बर)(?!\\p{L})';
/** A date, amount, number of posts or age: what must not be stated unsourced. */
const STATED = new RegExp(
  [
    `\\p{Nd}{1,2}(st|nd|rd|th)?\\s*(of\\s+)?${MONTH}`, `(?<!\\p{L})${MONTH}\\.?,?\\s+\\p{Nd}`, '\\p{Nd}{1,2}[/.-]\\p{Nd}{1,2}[/.-]\\p{Nd}{2,4}',
    '(₹|(?<!\\p{L})rs\\.?|(?<!\\p{L})inr)\\s*\\p{Nd}', '\\p{Nd}\\s*(rupees|rs(?!\\p{L})|रुपये|रुपए|रु)', '(fees?|शुल्क|फ़ीस|फीस)\\P{Nd}{0,25}\\p{Nd}',
    '\\p{Nd}\\s*(\\p{L}+\\s+)?(posts|vacancies|seats|पद|सीट)', '(?<!\\p{L})(age|आयु|उम्र)(?!\\p{L})\\P{Nd}{0,30}\\p{Nd}',
  ].join('|'),
  'iu',
);
const URL_IN_TEXT = /https?:\/\/[^\s)\]>]+/g;
const statesFact = (reply: string) => STATED.test(reply.replace(URL_IN_TEXT, ''));

/** The site named in the question: "BPSC" finds bpsc.bihar.gov.in. */
export function siteFor(sites: Site[], ...texts: string[]): Site {
  for (const text of texts) {
    const words = new Set(text.toLowerCase().match(/[a-z]{3,}/g) ?? []);
    const site = sites.find((s) => [s.domain.split('.')[0]!, ...(s.nameEn.match(/\b[A-Z]{3,}\b/g) ?? [])].some((w) => words.has(w.toLowerCase())));
    if (site) return site;
  }
  return NATIONAL_PORTAL;
}

/** Page titles come from other sites, so nothing in them may act as Markdown. */
const plain = (s: string) => s.replace(/[\\`*_[\]<>#|~]/g, ' ').replace(/https?:\/\//g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
const safeUrl = (url: string) => url.replace(/[()\s<>]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`);

export interface AnswerParts {
  reply: string;
  question: string;
  /** Older messages in this chat, newest first. */
  earlier: string[];
  lookedUp: boolean;
  cited: Page[];
  found: Page[];
  notices: NoticeSource[];
  sites: Site[];
  /** The student's exam, for finding the right site. */
  examName: string;
  now: Date;
}

/** Adds where a fact came from and when it was read. An exam fact with no
 *  source is not passed on: the student gets the official site instead. */
export function withSources(a: AnswerParts): string {
  const hi = /[\u0900-\u097F]/.test(a.reply || a.question);
  const day = (d: Date) => new Intl.DateTimeFormat(hi ? 'hi-IN' : 'en-IN', { day: 'numeric', month: hi ? 'long' : 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(d);
  const asks = asksExamFact(a.question, a.lookedUp);

  const cited = [...new Map(a.cited.map((p) => [p.url, p])).values()].slice(0, 3);
  const linked = a.notices.filter((n) => n.url && a.reply.includes(n.url));
  const notices = linked.length ? linked : asks && !cited.length ? a.notices.slice(0, 2) : [];
  const lines = [
    ...cited.map((p) => `- ${plain(p.title) || new URL(p.url).hostname}: ${safeUrl(p.url)} (${hi ? `${day(a.now)} को पढ़ा` : `read on ${day(a.now)}`})`),
    ...notices.map((n) => {
      const checked = n.checkedAt ? ` (${hi ? `RajyaRank ने ${day(new Date(n.checkedAt))} को जाँचा` : `checked by RajyaRank on ${day(new Date(n.checkedAt))}`})` : '';
      return `- ${hi ? 'RajyaRank नोटिस' : 'RajyaRank notice'}, ${plain(n.title)}${n.url ? `: ${safeUrl(n.url)}` : ''}${checked}`;
    }),
  ];
  if (lines.length) return `${a.reply}\n\n${hi ? 'स्रोत' : 'Sources'}:\n${lines.join('\n')}`;
  if (!asks) return a.reply;
  // Repeating a fact whose source was given earlier in the chat.
  if ((a.reply.match(URL_IN_TEXT) ?? []).some((u) => a.earlier.some((m) => m.includes(u)))) return a.reply;

  const site = siteFor(a.sites, a.question, ...a.earlier, a.examName);
  const links = a.found.length
    ? a.found.slice(0, 2).map((p) => `- ${plain(p.title) || new URL(p.url).hostname}: ${safeUrl(p.url)}`)
    : [`- ${hi ? site.nameHi : site.nameEn}: https://${site.domain}/`];
  const see = `${hi ? 'आधिकारिक साइट पर देखें' : 'Check the official site'}:\n${links.join('\n')}`;
  if (!statesFact(a.reply)) return a.reply ? `${a.reply}\n\n${see}` : see;
  return `${hi ? 'यह जानकारी RajyaRank के नोटिस में नहीं है और किसी आधिकारिक पेज पर भी नहीं मिली, इसलिए मैं अंदाज़ा नहीं लगाऊँगा।' : 'This isn’t in the notice on RajyaRank, and I couldn’t find it on an official page, so I won’t guess.'} ${see}`;
}
