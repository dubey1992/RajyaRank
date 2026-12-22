/**
 * Self-harm / crisis pre-check (Phase 9) — runs on every inbound chat
 * message BEFORE it reaches the model or any tool. A keyword match is a
 * deliberately blunt first pass: cheap, synchronous, and zero chance of the
 * model talking a distressed student through it instead of handing off.
 * Refining this into a real classifier is tracked separately; the handoff
 * contract (fixed caring response + Tele-MANAS, never "continue tutoring")
 * is the part that must not regress regardless of how the detection improves.
 */
const CRISIS_PATTERNS: RegExp[] = [
  /\bsuicid/i,
  /\bkill myself\b/i,
  /\bend my life\b/i,
  /\bna rehna chahta\b/i,
  /\bmarna chahta hu\b/i,
  /\bself[- ]?harm\b/i,
  /\bwant to die\b/i,
  /\bmujhe marna hai\b/i,
];

export function isCrisisMessage(text: string): boolean {
  return CRISIS_PATTERNS.some((re) => re.test(text));
}

export const CRISIS_RESPONSE_EN =
  "I'm really sorry you're feeling this way, and I'm glad you told someone. " +
  "I'm not able to help with this myself, but you deserve to talk to someone who can right now. " +
  'Please call Tele-MANAS on 14416 — it is free, confidential, and available 24x7 across India. ' +
  'If you are in immediate danger, please also tell a parent, teacher, or call emergency services. ' +
  "We'll pick your studies back up whenever you're ready.";

export const CRISIS_RESPONSE_HI =
  'मुझे सुनकर बहुत दुख हुआ कि आप ऐसा महसूस कर रहे हैं, और अच्छा हुआ आपने किसी को बताया। ' +
  'मैं इसमें खुद मदद नहीं कर सकता, लेकिन अभी आपको किसी ऐसे व्यक्ति से बात करनी चाहिए जो कर सके। ' +
  'कृपया Tele-MANAS को 14416 पर कॉल करें — यह पूरे भारत में मुफ़्त, गोपनीय और चौबीसों घंटे उपलब्ध है। ' +
  'अगर आप तुरंत किसी खतरे में हैं, तो कृपया अपने माता-पिता, शिक्षक को बताएं या आपातकालीन सेवाओं को कॉल करें। ' +
  'जब आप तैयार हों, हम पढ़ाई फिर से शुरू करेंगे।';
