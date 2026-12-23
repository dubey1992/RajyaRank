#!/usr/bin/env node
/**
 * SL-02 (ai-tutor-next backlog): production-safe CBSE Classes 3-8 school
 * structure — one Exam + one PUBLIC Course (classLevel set) per class, a
 * Mathematics Subject, and the NCERT chapter list as Chapters, one Topic per
 * Chapter. Structure only — no Questions, no Lessons — so nothing fabricated
 * ever reaches a real student; the AI question-drafts panel + reviewer
 * approval is still how real questions get added to these topics.
 *
 * Idempotent: every row is found by its natural name before being created,
 * never re-created or duplicated on a second run, and it reuses whatever
 * Course a given class already has (e.g. the non-production sample seed's
 * CBSE_CLASS_5/6/7_SELF courses in prisma/seed.ts) rather than making a
 * second one, so the two seeders coexist instead of fragmenting the class
 * list across two different Course rows for the same class.
 *
 * Chapter titles are this script's best-effort recall of the long-standing
 * NCERT Maths sequence (Math-Magic for 3-5, Mathematics for 6-8) — NCERT has
 * been rolling out a revised curriculum, and this could not be confirmed
 * against the exact current printing from this environment. Verify against
 * the current NCERT edition and correct any chapter name from the admin
 * Course Studio screen before treating this as final; a wrong chapter title
 * here is cheap to fix later and blocks nothing (no questions depend on the
 * exact wording, only on the Topic row existing).
 */
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

function slug(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

const CLASS_CHAPTERS = {
  3: {
    nameHi: 'गणित',
    chapters: [
      ['Where to Look From', 'कहाँ से देखें'],
      ['Fun with Numbers', 'संख्याओं से खेल'],
      ['Give and Take', 'जोड़-घटाव'],
      ['Long and Short', 'लंबा और छोटा'],
      ['Shapes and Designs', 'आकृतियाँ और डिज़ाइन'],
      ['Time Goes On', 'समय चलता रहता है'],
      ['Who is Heavier?', 'कौन भारी है?'],
      ['How Many Times?', 'कितनी बार?'],
      ['Play with Patterns', 'पैटर्न से खेल'],
      ['Jugs and Mugs', 'जग और मग'],
      ['Can We Share?', 'क्या हम बाँट सकते हैं?'],
      ['Smart Charts', 'स्मार्ट चार्ट'],
      ['Rupees and Paise', 'रुपये और पैसे'],
    ],
  },
  4: {
    nameHi: 'गणित',
    chapters: [
      ['Building with Bricks', 'ईंटों से निर्माण'],
      ['Long and Short', 'लंबा और छोटा'],
      ['A Trip to Bhopal', 'भोपाल की यात्रा'],
      ['Tick-Tick-Tick', 'टिक-टिक-टिक'],
      ['The Way the World Looks', 'दुनिया कैसी दिखती है'],
      ['The Junk Seller', 'कबाड़ी वाला'],
      ['Jugs and Mugs', 'जग और मग'],
      ['Carts and Wheels', 'गाड़ी और पहिए'],
      ['Halves and Quarters', 'आधा और चौथाई'],
      ['Play with Patterns', 'पैटर्न से खेल'],
      ['Tables and Shares', 'पहाड़े और बँटवारा'],
      ['How Heavy? How Light?', 'कितना भारी? कितना हल्का?'],
      ['Fields and Fences', 'खेत और बाड़'],
    ],
  },
  5: {
    nameHi: 'गणित',
    chapters: [
      ['The Fish Tale', 'मछली की कहानी'],
      ['Shapes and Angles', 'आकृतियाँ और कोण'],
      ['How Many Squares?', 'कितने वर्ग?'],
      ['Parts and Whole', 'भाग और पूर्ण'],
      ['Does it Look the Same?', 'क्या यह एक जैसा दिखता है?'],
      ['Be My Multiple, I\u2019ll be Your Factor', 'गुणज और गुणनखंड'],
      ['Can You See the Pattern?', 'क्या आप पैटर्न देख सकते हैं?'],
      ['Mapping Your Way', 'मानचित्र पढ़ना'],
      ['Boxes and Sketches', 'बक्से और रेखाचित्र'],
      ['Tenths and Hundredths', 'दशमांश और शतांश'],
      ['Area and its Boundary', 'क्षेत्रफल और परिमाप'],
      ['Smart Charts', 'स्मार्ट चार्ट'],
      ['Ways to Multiply and Divide', 'गुणा और भाग के तरीके'],
      ['How Big? How Heavy?', 'कितना बड़ा? कितना भारी?'],
    ],
  },
  6: {
    nameHi: 'गणित',
    chapters: [
      ['Knowing Our Numbers', 'अपनी संख्याओं को जानना'],
      ['Whole Numbers', 'पूर्ण संख्याएँ'],
      ['Playing with Numbers', 'संख्याओं से खेलना'],
      ['Basic Geometrical Ideas', 'आधारभूत ज्यामितीय अवधारणाएँ'],
      ['Understanding Elementary Shapes', 'प्रारंभिक आकृतियों को समझना'],
      ['Integers', 'पूर्णांक'],
      ['Fractions', 'भिन्न'],
      ['Decimals', 'दशमलव'],
      ['Data Handling', 'आँकड़ों का प्रबंधन'],
      ['Mensuration', 'क्षेत्रमिति'],
      ['Algebra', 'बीजगणित'],
      ['Ratio and Proportion', 'अनुपात और समानुपात'],
      ['Symmetry', 'सममिति'],
      ['Practical Geometry', 'प्रायोगिक ज्यामिति'],
    ],
  },
  7: {
    nameHi: 'गणित',
    chapters: [
      ['Integers', 'पूर्णांक'],
      ['Fractions and Decimals', 'भिन्न और दशमलव'],
      ['Data Handling', 'आँकड़ों का प्रबंधन'],
      ['Simple Equations', 'सरल समीकरण'],
      ['Lines and Angles', 'रेखाएँ और कोण'],
      ['The Triangle and its Properties', 'त्रिभुज और उसके गुण'],
      ['Congruence of Triangles', 'त्रिभुजों की सर्वांगसमता'],
      ['Comparing Quantities', 'राशियों की तुलना'],
      ['Rational Numbers', 'परिमेय संख्याएँ'],
      ['Practical Geometry', 'प्रायोगिक ज्यामिति'],
      ['Perimeter and Area', 'परिमाप और क्षेत्रफल'],
      ['Algebraic Expressions', 'बीजीय व्यंजक'],
      ['Exponents and Powers', 'घातांक और घात'],
      ['Symmetry', 'सममिति'],
      ['Visualising Solid Shapes', 'ठोस आकृतियों की कल्पना'],
    ],
  },
  8: {
    nameHi: 'गणित',
    chapters: [
      ['Rational Numbers', 'परिमेय संख्याएँ'],
      ['Linear Equations in One Variable', 'एक चर में रैखिक समीकरण'],
      ['Understanding Quadrilaterals', 'चतुर्भुजों को समझना'],
      ['Practical Geometry', 'प्रायोगिक ज्यामिति'],
      ['Data Handling', 'आँकड़ों का प्रबंधन'],
      ['Squares and Square Roots', 'वर्ग और वर्गमूल'],
      ['Cubes and Cube Roots', 'घन और घनमूल'],
      ['Comparing Quantities', 'राशियों की तुलना'],
      ['Algebraic Expressions and Identities', 'बीजीय व्यंजक और सर्वसमिकाएँ'],
      ['Visualising Solid Shapes', 'ठोस आकृतियों की कल्पना'],
      ['Mensuration', 'क्षेत्रमिति'],
      ['Exponents and Powers', 'घातांक और घात'],
      ['Direct and Inverse Proportions', 'प्रत्यक्ष और प्रतिलोम समानुपात'],
      ['Factorisation', 'गुणनखंडन'],
      ['Introduction to Graphs', 'आलेखों का परिचय'],
      ['Playing with Numbers', 'संख्याओं से खेलना'],
    ],
  },
};

async function main() {
  const allIndia = await prisma.state.upsert({
    where: { code: 'ALL_INDIA' },
    update: {},
    create: { code: 'ALL_INDIA', nameEn: 'All India', nameHi: 'अखिल भारत' },
  });
  const admin = await prisma.user.findFirst({ where: { id: 'seed-content_admin' } });
  const examBody = await prisma.examBody.upsert({
    where: { code: 'CBSE' },
    update: {},
    create: { code: 'CBSE', nameEn: 'Central Board of Secondary Education', nameHi: 'केंद्रीय माध्यमिक शिक्षा बोर्ड' },
  });

  for (const classLevel of Object.keys(CLASS_CHAPTERS).map(Number).sort((a, b) => a - b)) {
    const spec = CLASS_CHAPTERS[classLevel];
    const examCode = `CBSE_CLASS_${classLevel}`;
    const courseCode = `CBSE_CLASS_${classLevel}_SELF`;

    const exam =
      (await prisma.exam.findFirst({ where: { code: examCode, orgId: null } })) ??
      (await prisma.exam.create({
        data: { code: examCode, nameEn: `CBSE Class ${classLevel}`, nameHi: `सीबीएसई कक्षा ${classLevel}`, examBodyId: examBody.id, stateId: null },
      }));

    const course = await prisma.course.upsert({
      where: { code: courseCode },
      update: { classLevel, status: 'ACTIVE', visibility: 'PUBLIC' },
      create: {
        code: courseCode,
        stateId: allIndia.id,
        examId: exam.id,
        titleHi: `सीबीएसई कक्षा ${classLevel}`,
        titleEn: `CBSE Class ${classLevel}`,
        status: 'ACTIVE',
        visibility: 'PUBLIC',
        classLevel,
        createdBy: admin?.id,
      },
    });

    const subject =
      (await prisma.subject.findFirst({ where: { courseId: course.id, nameEn: 'Mathematics', deletedAt: null } })) ??
      (await prisma.subject.create({ data: { courseId: course.id, nameHi: spec.nameHi, nameEn: 'Mathematics', sequence: 1 } }));

    let created = 0;
    let reused = 0;
    for (const [i, [nameEn, nameHi]] of spec.chapters.entries()) {
      const sequence = i + 1;
      let chapter = await prisma.chapter.findFirst({ where: { subjectId: subject.id, nameEn, deletedAt: null } });
      if (chapter) {
        reused += 1;
      } else {
        chapter = await prisma.chapter.create({ data: { subjectId: subject.id, nameHi, nameEn, sequence } });
        created += 1;
      }
      const existingTopic = await prisma.topic.findFirst({ where: { chapterId: chapter.id, nameEn, deletedAt: null } });
      if (!existingTopic) {
        await prisma.topic.create({ data: { chapterId: chapter.id, nameHi, nameEn, sequence: 1, strand: slug(nameEn) } });
      }
    }
    console.log(`Class ${classLevel}: course ${courseCode} ready — ${created} chapter(s) created, ${reused} already existed (${spec.chapters.length} total).`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
