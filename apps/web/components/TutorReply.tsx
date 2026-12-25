import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** One reply from the tutor. Pictures are left out: a reply never needs one,
 *  and loading it would tell another site who is reading. */
export function TutorReply({ text }: { text: string }) {
  return (
    <div className="min-w-0 max-w-[90%] break-words rounded-lg bg-white px-3 py-2 text-sm leading-relaxed text-navy-900 [&>*:last-child]:mb-0 [&_a]:text-orange-600 [&_a]:underline [&_h1]:mb-1 [&_h1]:font-black [&_h2]:mb-1 [&_h2]:font-black [&_h3]:mb-1 [&_h3]:font-bold [&_li]:mb-1 [&_ol]:mb-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mb-2 [&_pre]:overflow-x-auto [&_table]:mb-2 [&_table]:block [&_table]:overflow-x-auto [&_td]:border [&_td]:border-line [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-line [&_th]:px-2 [&_th]:py-1 [&_ul]:mb-2 [&_ul]:list-disc [&_ul]:pl-5">
      <ReactMarkdown remarkPlugins={[remarkGfm]} disallowedElements={['img']}>{text}</ReactMarkdown>
    </div>
  );
}
