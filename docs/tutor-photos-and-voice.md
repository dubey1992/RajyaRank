# Asking the tutor by photo and voice

On RajyaRank AI Tutor and in a self-learning session, a student can photograph a question, say it, and have answers read out. Website only for now: the Android tutor still takes typed questions.

## Switches

All three are off to start with, in admin portal → Platform → Feature Switches. With all three off, both pages are exactly as before.

| Switch | What it shows |
|---|---|
| `tutor_photos` | The Photo button |
| `tutor_voice` | The Speak button. Separate from `voice_typing`, which is for My subjects |
| `tutor_read_aloud` | "Read it to me" under every answer |

The home and AI Tutor pages say "coming soon" for photo and voice until their switches are on.

## Photos

1. The browser makes the photo smaller (longest side 1600 pixels) and saves it as a JPEG.
2. `POST /agent/photos` checks that it really is a JPEG of at most 5 MB, removes the place and other hidden details, and stores it under `tutor-photos/` in the private bucket. A child's photo isn't stored until a parent has agreed. See [parent-consent.md](parent-consent.md).
3. `POST /agent/chat` takes its id as `photoId`. Claude gets the picture before the words. The latest two photos in a chat are sent again with each new question; for older ones the tutor asks for the photo again.

The tutor first writes out the question it read, then gives hints. It is told to turn away photos that aren't about studying, never to describe a person, and never to repeat a name, phone number or ID number. The page asks students not to photograph faces, names or phone numbers. We can't remove them from a picture ourselves, so one that is in the photo does reach Anthropic.

**Deleting.** The student can delete a photo in the chat, or under "Photos I sent". The file and its record both go; the words of the question stay. The API deletes photos older than 30 days (`TUTOR_PHOTO_DAYS`) every hour, whatever the switches say. If a file can't be deleted, it is tried again an hour later and an error is logged.

The buckets need lifecycle rules for `tutor-photos/`, set in production on 25 December 2026. The main bucket keeps old versions of files, and the backup bucket in Singapore ignores deletions, so without the rules a deleted photo would stay in both. Main bucket: expire after 31 days, old versions after 1 day. Backup bucket: 1 day for both. Setting lifecycle rules replaces all of a bucket's rules, so keep these when adding others. The privacy page (section 9) makes these promises to students; change both together.

**Limits and cost.** 40 photos a day for each student (`TUTOR_PHOTOS_PER_DAY`), or the plan's own number while `fair_limits` is on (see [student-plans.md](student-plans.md#limits)). A photo question counts as one tutor question. A photo is about 2,500 tokens, so on the everyday model it adds well under ₹1. This is an estimate, not a measured cost.

## Speaking

The browser turns speech into text and puts it in the question box. Nothing is sent until the student presses Send. RajyaRank never receives the sound. Newer browsers can do this on the device, and then we ask for that; others may send the sound to their maker, such as Google or Apple. The page says so. Firefox can't do it, and the student is told to type instead.

"rajya rank", "raj rank" and "rajyaranked" are corrected to "RajyaRank". "राज्य रैंक" is left alone, because in Hindi it also means a rank in the state.

## Reading out

Only voices that are on the device are used, so answers aren't sent to anyone. Hindi or English is chosen from the answer. If the device has no voice for that language, the student is told how to add one.

## In the code

- `agent/tutor-photos.service.ts` and `.controller.ts`; `PHOTO_PROMPT` in `agent/agent.service.ts`; column `agent_chat_messages.photo_asset_id`.
- `components/TutorAskTools.tsx`, `components/ReadAloud.tsx` and `lib/speech.ts` in the website; `speech-text.ts` in contracts.
- Tests: `tutor-photos.service.spec.ts`, `speech-text.spec.ts`, `agent.service.spec.ts`, `apps/api/test/tutor-photos.int-spec.ts`, `e2e/tests/tutor-photos-voice.spec.ts`.
