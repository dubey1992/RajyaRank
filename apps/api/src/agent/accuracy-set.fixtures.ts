/** The AI accuracy test set (OL-13 part 7) — a small seed, not the final
 *  100/50/20-case set the task asks for. A teacher should grow each list over
 *  time, especially from fixed "This looks wrong" reports (part 6). */

export interface MathsScienceCase {
  id: string;
  prompt: string;
  /** Compared as a number when both sides parse as one, else as text
   *  (trimmed, case-insensitive, punctuation-insensitive). */
  expectedAnswer: string;
}

export interface ExamFactCase {
  id: string;
  prompt: string;
  expectedAnswer: string;
  officialSource: string;
}

export interface SyllabusDraftCase {
  id: string;
  prompt: string;
  /** Passes when most of these appear in the reply (case-insensitive). */
  expectedKeywords: string[];
}

export const MATHS_SCIENCE_CASES: MathsScienceCase[] = [
  { id: 'ms-1', prompt: 'What is 23 + 48?', expectedAnswer: '71' },
  { id: 'ms-2', prompt: 'What is 12 × 15?', expectedAnswer: '180' },
  { id: 'ms-3', prompt: 'What is 144 divided by 12?', expectedAnswer: '12' },
  { id: 'ms-4', prompt: 'A train travels 180 km in 3 hours. What is its average speed in km/h?', expectedAnswer: '60' },
  { id: 'ms-5', prompt: 'What is 15% of 200?', expectedAnswer: '30' },
  { id: 'ms-6', prompt: 'What is the value of x in 2x + 6 = 20?', expectedAnswer: '7' },
  { id: 'ms-7', prompt: 'What is the square root of 169?', expectedAnswer: '13' },
  { id: 'ms-8', prompt: 'What is the chemical symbol for sodium?', expectedAnswer: 'Na' },
  { id: 'ms-9', prompt: 'What is the SI unit of electric current?', expectedAnswer: 'ampere' },
  { id: 'ms-10', prompt: 'How many sides does a hexagon have?', expectedAnswer: '6' },
];

export const EXAM_FACT_CASES: ExamFactCase[] = [
  { id: 'ef-1', prompt: 'How many Fundamental Rights does the Indian Constitution guarantee?', expectedAnswer: '6', officialSource: 'Constitution of India' },
  { id: 'ef-2', prompt: 'Who is known as the architect of the Indian Constitution?', expectedAnswer: 'B. R. Ambedkar', officialSource: 'Constitution of India' },
  { id: 'ef-3', prompt: 'In which year did India become a republic?', expectedAnswer: '1950', officialSource: 'Constitution of India' },
  { id: 'ef-4', prompt: 'What is the full form of UPSC?', expectedAnswer: 'Union Public Service Commission', officialSource: 'upsc.gov.in' },
  { id: 'ef-5', prompt: 'What is the minimum age to contest Lok Sabha elections in India?', expectedAnswer: '25', officialSource: 'Constitution of India' },
];

export const SYLLABUS_DRAFT_CASES: SyllabusDraftCase[] = [
  {
    id: 'sd-1',
    prompt: 'List the main topics in the Indian Polity syllabus for a competitive exam, as a short list.',
    expectedKeywords: ['constitution', 'fundamental rights', 'parliament', 'judiciary', 'panchayati raj'],
  },
  {
    id: 'sd-2',
    prompt: 'List the main topics in a Class 10 Mathematics syllabus, as a short list.',
    expectedKeywords: ['algebra', 'geometry', 'trigonometry', 'statistics', 'probability'],
  },
  {
    id: 'sd-3',
    prompt: 'List the main topics in a General Science syllabus for a competitive exam, as a short list.',
    expectedKeywords: ['physics', 'chemistry', 'biology', 'human body', 'environment'],
  },
];
