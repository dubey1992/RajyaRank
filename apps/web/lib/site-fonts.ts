import { Bricolage_Grotesque, Inter } from 'next/font/google';
import localFont from 'next/font/local';

/** Fonts of the public website only: imported by its header and pages, so
 *  signed-in student pages never download them. Only the headline font is
 *  fetched ahead of the page's CSS: more than one slows the first paint on a
 *  phone, and text shows in a matching fallback meanwhile. */
const inter = Inter({ subsets: ['latin'], weight: 'variable', variable: '--font-inter', display: 'swap', preload: false });
const bricolage = Bricolage_Grotesque({ subsets: ['latin'], weight: '800', variable: '--font-bricolage', display: 'swap' });
/** Inter's own rupee sign, and nothing else. Google keeps it in a 95 KB file of
 *  extra Latin letters that every page with a price would otherwise fetch. */
const rupee = localFont({
  src: './fonts/inter-rupee.woff2',
  weight: '100 900',
  variable: '--font-rupee',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [{ prop: 'unicode-range', value: 'U+20B9' }],
});

/** Put on the outermost element of anything in the website's look. */
export const SITE_CLASS = `rr-site font-body ${inter.variable} ${bricolage.variable} ${rupee.variable}`;
