import { Injectable } from '@nestjs/common';
import {
  PRACTICE_MAX_AGE_MS,
  gradeQuestion,
  masteryByTag,
  masteryByType,
  pickPracticeQuestions,
  responseProblem,
  sumCells,
  toPublicQuestion,
  type AnswerRecord,
  type ClassMastery,
  type Learner,
  type MasteryCell,
  type PracticeAnswerRequest,
  type PracticeErrorCode,
  type PracticeFeedback,
  type PracticeView,
  type QuestionType,
  type Stage,
  type StudentMastery,
} from '@novel/shared';
import {
  badRequest,
  conflict,
  isUniqueViolation,
  notFound,
} from '../common/errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PlayService } from '../play/play.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toGradable } from '../questions/mappers.js';

const practiceError = (code: PracticeErrorCode, message: string) =>
  conflict(code, message);

type StudentRecord = AnswerRecord & { studentId: string };

const questionFields = {
  select: { type: true, grammarTag: true },
} as const;

/** Câu hỏi em được luyện: đang dùng, đúng cấp học của em (hoặc dùng cho cả hai cấp). */
const poolWhere = (stage: Stage): Prisma.QuestionWhereInput => ({
  status: 'ACTIVE',
  OR: [{ stage }, { stage: null }],
});

const isExpired = (startedAt: Date, now: Date) =>
  now.getTime() - startedAt.getTime() > PRACTICE_MAX_AGE_MS;

const practiceInclude = {
  answers: true,
} satisfies Prisma.PracticeSetInclude;

type PracticeRow = Prisma.PracticeSetGetPayload<{
  include: typeof practiceInclude;
}>;

@Injectable()
export class MasteryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly play: PlayService,
  ) {}

  /**
   * Mọi câu các em đã làm và đã được chấm: game ngữ pháp (lượt đã xong), đề (lượt đã nộp)
   * và luyện dạng yếu. Câu bỏ trống trong đề không có dòng nào nên không tính.
   */
  async records(studentIds: string[]): Promise<StudentRecord[]> {
    if (studentIds.length === 0) return [];
    const [games, exams, practice] = await Promise.all([
      this.prisma.playQuestionAnswer.findMany({
        where: {
          session: { studentId: { in: studentIds }, finishedAt: { not: null } },
        },
        select: {
          correct: true,
          question: questionFields,
          session: { select: { studentId: true, finishedAt: true } },
        },
      }),
      this.prisma.examAnswer.findMany({
        where: {
          correct: { not: null },
          attempt: {
            studentId: { in: studentIds },
            submittedAt: { not: null },
          },
        },
        select: {
          correct: true,
          item: { select: { question: questionFields } },
          attempt: { select: { studentId: true, submittedAt: true } },
        },
      }),
      this.prisma.practiceAnswer.findMany({
        where: { set: { studentId: { in: studentIds } } },
        select: {
          correct: true,
          answeredAt: true,
          question: questionFields,
          set: { select: { studentId: true } },
        },
      }),
    ]);
    return [
      ...games.map((a) => ({
        studentId: a.session.studentId,
        type: a.question.type,
        grammarTag: a.question.grammarTag,
        correct: a.correct,
        at: a.session.finishedAt!,
      })),
      ...exams.map((a) => ({
        studentId: a.attempt.studentId,
        type: a.item.question.type,
        grammarTag: a.item.question.grammarTag,
        correct: a.correct!,
        at: a.attempt.submittedAt!,
      })),
      ...practice.map((a) => ({
        studentId: a.set.studentId,
        type: a.question.type,
        grammarTag: a.question.grammarTag,
        correct: a.correct,
        at: a.answeredAt,
      })),
    ];
  }

  /** Các dạng có câu trong ngân hàng cho một cấp học. */
  private async availableTypes(stage: Stage): Promise<QuestionType[]> {
    const rows = await this.prisma.question.groupBy({
      by: ['type'],
      where: poolWhere(stage),
    });
    return rows.map((r) => r.type);
  }

  // ───────────── Học sinh ─────────────

  async studentMastery(studentId: string): Promise<StudentMastery> {
    const learner = await this.play.learner(studentId);
    const [records, available, open] = await Promise.all([
      this.records([studentId]),
      this.availableTypes(learner.stage),
      this.openPractice(studentId),
    ]);
    return {
      types: masteryByType(records, available),
      tags: masteryByTag(records),
      canPractice: available.length > 0,
      openPractice: open
        ? {
            id: open.id,
            answered: open.answers.length,
            total: open.questionIds.length,
          }
        : null,
    };
  }

  private async openPractice(studentId: string) {
    const row = await this.prisma.practiceSet.findFirst({
      where: {
        studentId,
        finishedAt: null,
        startedAt: { gt: new Date(Date.now() - PRACTICE_MAX_AGE_MS) },
      },
      orderBy: { startedAt: 'desc' },
      include: practiceInclude,
    });
    return row;
  }

  async startPractice(
    studentId: string,
    focusType: QuestionType | null,
  ): Promise<PracticeView> {
    // Đang có lượt cùng loại làm dở (vd: bấm "Làm bài" lần nữa) thì làm tiếp lượt đó.
    const open = await this.prisma.practiceSet.findFirst({
      where: {
        studentId,
        focusType,
        finishedAt: null,
        startedAt: { gt: new Date(Date.now() - PRACTICE_MAX_AGE_MS) },
      },
      orderBy: { startedAt: 'desc' },
      include: practiceInclude,
    });
    if (open) return this.view(open);

    const learner: Learner = await this.play.learner(studentId);
    const [records, pool, lastAnswers] = await Promise.all([
      this.records([studentId]),
      this.prisma.question.findMany({
        where: {
          ...poolWhere(learner.stage),
          ...(focusType ? { type: focusType } : {}),
        },
        select: { id: true, type: true },
      }),
      this.lastResults(studentId),
    ]);
    const mastery = masteryByType(records, [
      ...new Set(pool.map((q) => q.type)),
    ]);
    const questionIds = pickPracticeQuestions(
      mastery,
      pool.map((q) => ({
        id: q.id,
        type: q.type,
        lastCorrect: lastAnswers.get(q.id) ?? null,
      })),
      { focusType },
    );
    if (questionIds.length === 0)
      throw practiceError(
        'practice_unavailable',
        focusType
          ? 'Chưa có câu hỏi dạng này để luyện'
          : 'Thầy cô chưa thêm câu hỏi để luyện',
      );

    const set = await this.prisma.practiceSet.create({
      data: { studentId, focusType, questionIds },
      include: practiceInclude,
    });
    return this.view(set);
  }

  /** Lần gần nhất em làm từng câu: đúng hay sai. */
  private async lastResults(studentId: string): Promise<Map<string, boolean>> {
    const [games, exams, practice] = await Promise.all([
      this.prisma.playQuestionAnswer.findMany({
        where: { session: { studentId, finishedAt: { not: null } } },
        select: {
          questionId: true,
          correct: true,
          session: { select: { finishedAt: true } },
        },
      }),
      this.prisma.examAnswer.findMany({
        where: {
          correct: { not: null },
          attempt: { studentId, submittedAt: { not: null } },
        },
        select: {
          correct: true,
          item: { select: { questionId: true } },
          attempt: { select: { submittedAt: true } },
        },
      }),
      this.prisma.practiceAnswer.findMany({
        where: { set: { studentId } },
        select: { questionId: true, correct: true, answeredAt: true },
      }),
    ]);
    const rows = [
      ...games.map((a) => ({
        id: a.questionId,
        correct: a.correct,
        at: a.session.finishedAt!,
      })),
      ...exams.map((a) => ({
        id: a.item.questionId,
        correct: a.correct!,
        at: a.attempt.submittedAt!,
      })),
      ...practice.map((a) => ({
        id: a.questionId,
        correct: a.correct,
        at: a.answeredAt,
      })),
    ].sort((a, b) => a.at.getTime() - b.at.getTime());
    return new Map(rows.map((r) => [r.id, r.correct]));
  }

  private async findSet(studentId: string, id: string) {
    const set = await this.prisma.practiceSet.findUnique({
      where: { id },
      include: practiceInclude,
    });
    if (!set || set.studentId !== studentId)
      throw notFound('Không tìm thấy lượt luyện');
    return set;
  }

  async getPractice(studentId: string, id: string): Promise<PracticeView> {
    return this.view(await this.findSet(studentId, id));
  }

  async answer(
    studentId: string,
    id: string,
    body: PracticeAnswerRequest,
  ): Promise<PracticeFeedback> {
    const set = await this.findSet(studentId, id);
    if (!set.questionIds.includes(body.questionId))
      throw badRequest(
        'invalid_response',
        'Câu hỏi không thuộc lượt luyện này',
      );
    const question = await this.prisma.question.findUnique({
      where: { id: body.questionId },
    });
    if (!question) throw notFound('Không tìm thấy câu hỏi');
    const gradable = toGradable(question);

    // Mỗi câu chỉ chấm lần đầu: gửi lại (mạng chập chờn) thì trả kết quả đã lưu.
    const existing = set.answers.find((a) => a.questionId === body.questionId);
    if (existing)
      return feedbackOf(gradable, question.explanation, existing.correct);

    if (set.finishedAt)
      throw practiceError('practice_finished', 'Lượt luyện này đã xong');
    if (isExpired(set.startedAt, new Date()))
      throw practiceError(
        'practice_expired',
        'Lượt luyện đã quá lâu, em bắt đầu lượt mới nhé',
      );
    const problem = responseProblem(
      question.type,
      body.response,
      gradable.options.length,
    );
    if (problem || body.response === null)
      throw badRequest('invalid_response', problem ?? 'Em chưa trả lời');

    const correct = gradeQuestion(gradable, body.response);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.practiceAnswer.create({
          data: {
            setId: set.id,
            questionId: question.id,
            response: body.response as Prisma.InputJsonValue,
            correct,
          },
        });
        const answered = await tx.practiceAnswer.count({
          where: { setId: set.id },
        });
        if (answered >= set.questionIds.length)
          await tx.practiceSet.update({
            where: { id: set.id },
            data: { finishedAt: new Date() },
          });
      });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      // Hai lần gửi cùng lúc: lần kia đã lưu trước.
      const saved = await this.prisma.practiceAnswer.findUniqueOrThrow({
        where: {
          setId_questionId: { setId: set.id, questionId: question.id },
        },
      });
      return feedbackOf(gradable, question.explanation, saved.correct);
    }
    return feedbackOf(gradable, question.explanation, correct);
  }

  private async view(set: PracticeRow): Promise<PracticeView> {
    const questions = await this.prisma.question.findMany({
      where: { id: { in: set.questionIds } },
      include: { passage: true },
    });
    const byId = new Map(questions.map((q) => [q.id, q]));
    const answers = new Map(set.answers.map((a) => [a.questionId, a]));
    const passages: PracticeView['passages'] = {};
    const items: PracticeView['items'] = [];
    for (const qid of set.questionIds) {
      const q = byId.get(qid);
      if (!q) continue;
      if (q.passage)
        passages[q.passage.id] = {
          title: q.passage.title,
          text: q.passage.text,
        };
      const gradable = toGradable(q);
      const a = answers.get(qid);
      items.push({
        question: toPublicQuestion({
          id: q.id,
          type: q.type,
          prompt: q.prompt,
          hint: q.hint,
          options: gradable.options,
          passageId: q.passageId,
        }),
        result: a
          ? {
              ...feedbackOf(gradable, q.explanation, a.correct),
              response: a.response,
            }
          : null,
      });
    }
    return {
      id: set.id,
      focusType: set.focusType,
      startedAt: set.startedAt.toISOString(),
      finishedAt: set.finishedAt?.toISOString() ?? null,
      items,
      passages,
    };
  }

  // ───────────── Giáo viên ─────────────

  async classMastery(classId: string): Promise<ClassMastery> {
    const cls = await this.prisma.classGroup.findUnique({
      where: { id: classId },
      include: {
        students: {
          where: { isActive: true },
          select: { id: true, displayName: true, username: true },
          orderBy: { displayName: 'asc' },
        },
      },
    });
    if (!cls) throw notFound('Không tìm thấy lớp');

    const [records, available] = await Promise.all([
      this.records(cls.students.map((s) => s.id)),
      this.availableTypes(cls.stage),
    ]);
    const types = masteryByType(records, available)
      .map((m) => m.type)
      .sort((a, b) => typeOrder(a) - typeOrder(b));

    const students = cls.students
      .map((s) => {
        const mine = records.filter((r) => r.studentId === s.id);
        const cells: Partial<Record<QuestionType, MasteryCell>> = {};
        for (const m of masteryByType(mine, types)) cells[m.type] = cellOf(m);
        return { ...s, cells };
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'vi'));

    const totals: Partial<Record<QuestionType, MasteryCell>> = {};
    for (const t of types)
      totals[t] = sumCells(students.map((s) => s.cells[t]!));

    return {
      classGroup: { id: cls.id, name: cls.name, grade: cls.grade },
      types,
      students,
      totals,
      tags: masteryByTag(records),
    };
  }
}

const TYPE_ORDER = [
  'pronunciation',
  'stress',
  'mcq',
  'verb_form',
  'word_form',
  'error',
  'reorder',
  'rewrite',
  'fill',
  'true_false',
] as const satisfies readonly QuestionType[];
const typeOrder = (t: QuestionType) =>
  (TYPE_ORDER as readonly QuestionType[]).indexOf(t);

const cellOf = (m: MasteryCell): MasteryCell => ({
  total: m.total,
  recent: m.recent,
  recentCorrect: m.recentCorrect,
  rate: m.rate,
});

function feedbackOf(
  gradable: ReturnType<typeof toGradable>,
  explanation: string | null,
  correct: boolean,
): PracticeFeedback {
  return {
    correct,
    correctIndex: gradable.correct,
    accepted: [...gradable.accepted],
    explanation,
  };
}
