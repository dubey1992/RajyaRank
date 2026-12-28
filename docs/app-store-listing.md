# App store listing text (UF-05)

The Android app's Play Store listing lives in Play Console, not in this repo (see the submission kit
the owner already has), so there is no file here that publishing updates automatically. This page is
the drafted copy for OL-11 ("Tell people what they can do now") — copy it into Play Console by hand,
and keep it in step with `apps/web/lib/site.ts` / `packages/contracts/src/feature-flags.ts` by eye,
the same way the website's marketing pages are kept flag-aware (`docs/marketing-site.md`).

**Only what is on by default is drafted below** (`defaultOn: true` in `feature-flags.ts`: the AI tutor
itself, self-learning, RajyaRank expert doubts, the parent weekly summary). Everything that ships
behind an off-by-default switch — asking by photo or voice, every class Nursery to 12, My subjects and
reading a syllabus photo, a parent's consent link and progress page, syllabus-less "any exam" — is
listed separately under "Add once switched on", **not** in the copy meant to go live today. Before
pasting either into Play Console, check the real production flags (Super Admin → Feature flags), not
just this file: a flag can be on in production even though it defaults off.

## Short description (max 80 characters)

- English: `AI tutor, mock tests & current affairs for UPSC, SSC, Railways & more`
- Hindi: `UPSC, SSC, रेलवे की तैयारी: AI ट्यूटर, मॉक टेस्ट और करेंट अफेयर्स`

## Full description

**English**

> Prepare for government exams — UPSC, SSC, Railways, Banking, BPSC and other state PSCs — in Hindi
> or English, with RajyaRank.
>
> No coaching institute needed to start. Sign up free and use:
>
> - **RajyaRank AI Tutor** — ask a question by typing, in Hindi or English, and get hints before
>   answers instead of just the answer. Exam dates, fees and eligibility come only from official
>   notices, with the source linked.
> - **A daily study plan** that adapts to your exam and how much time you have.
> - **Mock tests** with accuracy, time, weak topics and detailed solutions.
> - **Current affairs**, updated daily, with a revision centre for anything you got wrong.
> - **A RajyaRank expert** to ask when you're stuck.
>
> If you're a parent: a weekly summary of your child's week lands in your email — no extra app or
> sign-up needed.
>
> Coaching institutes can bring their own batches, courses and tests onto RajyaRank too — see
> rajyarank.com/request-demo.

**Hindi**

> UPSC, SSC, रेलवे, बैंकिंग, BPSC और दूसरे राज्यों की PSC परीक्षाओं की तैयारी, हिंदी या अंग्रेज़ी में,
> RajyaRank के साथ।
>
> शुरू करने के लिए किसी कोचिंग संस्थान की ज़रूरत नहीं। मुफ़्त साइन अप करें और पाएँ:
>
> - **RajyaRank AI ट्यूटर** — हिंदी या अंग्रेज़ी में टाइप करके सवाल पूछें और जवाब से पहले संकेत पाएँ,
>   सीधा जवाब नहीं। परीक्षा की तारीख, फ़ीस और पात्रता सिर्फ़ आधिकारिक सूचनाओं से, स्रोत के लिंक के साथ।
> - **दैनिक स्टडी प्लान**, जो आपकी परीक्षा और समय के हिसाब से बनता है।
> - **मॉक टेस्ट**, सटीकता, समय, कमज़ोर टॉपिक और विस्तृत समाधान के साथ।
> - **करेंट अफेयर्स**, रोज़ अपडेट, और गलत प्रश्नों के लिए रिवीज़न सेंटर।
> - **RajyaRank विशेषज्ञ**, जब आप अटक जाएँ।
>
> अभिभावकों के लिए: बच्चे के हफ़्ते का सारांश हर हफ़्ते आपके ईमेल पर आता है, किसी अलग ऐप या साइन अप के
> बिना।
>
> कोचिंग संस्थान भी अपने बैच, कोर्स और टेस्ट RajyaRank पर ला सकते हैं — देखें rajyarank.com/request-demo।

## Add once switched on

Add a line for each, once its flag is confirmed on in production — don't pre-announce:

- `tutor_photos` / `tutor_voice`: "Ask by typing, speaking or with a photo of the question."
- `simple_start`: "Every class, Nursery to 12, any board."
- `my_subjects`: "Add your school subjects from a photo of the syllabus."
- `parent_link`: "Share a link with a parent — no app or account needed for them to see progress."
- `any_exam`: "Studying for an exam that isn't listed? Type its name and get a syllabus and plan."
