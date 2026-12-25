/** Words between a microphone or a loudspeaker and the tutor (OL-04). */

/** Speech-to-text splits the name into everyday words. "राज्य रैंक" is left
 *  alone: in Hindi it also means a rank in the state. */
export const fixBrandName = (heard: string) => heard.replace(/\b(?:rajya\s*rank(?:ed)?|raj\s+rank)\b/gi, 'RajyaRank');

/** Names a speech service may be told to listen for, where it takes hints. */
export const SPEECH_HINTS = ['RajyaRank', 'Hey RajyaRank', 'राज्य रैंक'];

const SAID = {
  hi: { name: 'राज्य रैंक', times: ' गुणा ', divided: ' भाग ', root: ' वर्गमूल ', squared: ' का वर्ग ', cubed: ' का घन ' },
  en: { name: 'Raajya Rank', times: ' times ', divided: ' divided by ', root: ' square root of ', squared: ' squared ', cubed: ' cubed ' },
};
const MAX_PIECE = 180;

/** Hindi when most of the letters are Hindi. */
export function speechLanguage(text: string): 'hi' | 'en' {
  const hindi = text.match(/[\u0900-\u097F]/g)?.length ?? 0;
  const latin = text.match(/[A-Za-z]/g)?.length ?? 0;
  return hindi > latin ? 'hi' : 'en';
}

/** A reply as it should be read out: no Markdown signs or web addresses, and
 *  "RajyaRank" said as a name, not spelled. In short pieces, because some
 *  browsers stop in the middle of a long one. */
export function speechPieces(markdown: string): { language: 'hi' | 'en'; pieces: string[] } {
  const plain = markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, ' ') // the line under a table's headings
    .replace(/^\s*(?:#{1,6}|>|[-*+])\s+/gm, '')
    .replace(/\|/g, ', ')
    .replace(/[*_`~]+/g, '');
  const language = speechLanguage(plain);
  const say = SAID[language];
  const words = plain
    .replace(/rajya\s*rank/gi, say.name)
    .replace(/×/g, say.times)
    .replace(/÷/g, say.divided)
    .replace(/√/g, say.root)
    .replace(/²/g, say.squared)
    .replace(/³/g, say.cubed);

  const pieces: string[] = [];
  for (const sentence of words.split(/(?<=[।?!])|(?<=\.)(?=\s)|\n+/)) {
    let rest = sentence.replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '');
    while (rest.length > MAX_PIECE) {
      const space = rest.lastIndexOf(' ', MAX_PIECE);
      const cut = space > 0 ? space : MAX_PIECE;
      pieces.push(rest.slice(0, cut));
      rest = rest.slice(cut).trim();
    }
    if (/[\p{L}\p{N}]/u.test(rest)) pieces.push(rest);
  }
  return { language, pieces };
}
