import { Injectable } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { examTitle, type AskSyllabus, type MyExamView, type SyllabusDraftView } from '@rajyarank/contracts';
import { AppError } from '../common/errors/app-error';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { PrismaService } from '../prisma/prisma.service';
import { AgentService } from './agent.service';
import { SyllabusDraftService } from './syllabus-draft.service';

const DEFAULT_MINUTES = 120;

/** "My exam" (OL-09): a syllabus and a plan for the exam a student has named,
 *  whether or not RajyaRank has anything for it. */
@Injectable()
export class MyExamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly features: FeatureFlagsService,
    private readonly agent: AgentService,
    private readonly drafts: SyllabusDraftService,
  ) {}

  /** The student's exam goal. RajyaRank's school classes are held as exams too,
   *  and aren't one. */
  private async goal(p: Principal) {
    if (p.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    await this.features.assertOn('any_exam', p);
    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId: p.userId },
      select: {
        customExamName: true, targetDate: true, dailyStudyMinutes: true,
        targetExam: { select: { id: true, nameHi: true, nameEn: true, examBody: { select: { code: true, nameHi: true, nameEn: true } }, courses: { where: { classLevel: { not: null } }, take: 1, select: { id: true } } } },
      },
    });
    const { targetExam, customExamName: own } = profile ?? {};
    const exam: MyExamView['exam'] = own ? { id: null, nameHi: own, nameEn: own } : targetExam && !targetExam.courses.length ? { id: targetExam.id, nameHi: examTitle(targetExam, true), nameEn: examTitle(targetExam, false) } : null;
    return { profile, exam };
  }

  async get(p: Principal): Promise<MyExamView> {
    const { profile, exam } = await this.goal(p);
    const [topics, latest, concepts, notices, publicSyllabus] = await Promise.all([
      this.prisma.customTopic.count({ where: { studentId: p.userId, deletedAt: null } }),
      exam && (await this.features.isOn('tutor_syllabus', p)) ? this.drafts.latest(p) : null,
      exam?.id ? this.prisma.concept.count({ where: { examId: exam.id } }) : 0,
      exam?.id ? this.prisma.officialNotice.count({ where: { examId: exam.id, status: 'PUBLISHED' } }) : 0,
      this.features.isOn('public_syllabus', p),
    ]);
    return {
      exam,
      examDate: profile?.targetDate?.toISOString().slice(0, 10) ?? null,
      minutesPerDay: profile?.dailyStudyMinutes ?? DEFAULT_MINUTES,
      // The tutor may have made it for something else.
      draftId: latest && exam && [exam.nameHi, exam.nameEn].some((n) => title(n) === latest.title) ? latest.id : null,
      topics,
      rajyarank: { syllabus: publicSyllabus && concepts > 0, notices },
    };
  }

  async syllabus(p: Principal, { locale, fresh }: AskSyllabus): Promise<SyllabusDraftView> {
    const { exam } = await this.goal(p);
    const hi = locale === 'hi';
    if (!exam) throw AppError.conflict(hi ? 'पहले अपनी परीक्षा चुनें।' : 'Choose your exam first.');
    const name = title(hi ? exam.nameHi : exam.nameEn);
    // Sent to Claude and may be kept for others, so nothing personal.
    if (/@|\p{Nd}{6,}/u.test(name)) throw AppError.conflict(hi ? 'परीक्षा के नाम में ईमेल या लंबा नंबर न लिखें। नाम बदलकर फिर कोशिश करें।' : 'An exam name can’t have an email or a long number in it. Change the name and try again.');
    const asked = { title: name, hi, fresh, examId: exam.id };
    // RajyaRank's own, or one already read: no AI, so nothing to pay or wait for.
    return (await this.drafts.ready(p, asked)) ?? this.agent.runStudentTurn(p, (_, giveBack) => this.drafts.begin(p, asked, { giveBack }));
  }
}

const title = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, 100).trim();
