// C5 — "Em hay sai dạng nào" + "Luyện dạng yếu" + bảng lớp × dạng, trên database thật.
// Cần `npm run db:up`. Test tạo lớp, học sinh, câu hỏi riêng (có TAG) và xoá hết khi xong.
// Ngân hàng thật có thể có câu khác cùng dạng: test tra đáp án từ database chứ không đoán.
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type {
  AssignmentDetail,
  ClassMastery,
  PlayAssignment,
  PracticeFeedback,
  PracticeView,
  StudentCredentials,
  StudentMastery,
} from '@novel/shared';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { toGradable } from './../src/questions/mappers.js';
import { createApp, loginAsTestAdmin } from './helpers.js';

const TAG = `e2m${process.pid}`;

function studentCookie(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = raw?.find((c) => c.startsWith('ng_student='));
  if (!cookie) throw new Error('Không có cookie ng_student');
  return cookie.split(';')[0];
}

describe('Type mastery (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: string;
  let cleanupAdmin: () => Promise<void>;
  let classId: string;
  let student: string;
  let other: string;
  const studentIds: string[] = [];
  const http = () => request(app.getHttpServer());
  const as = (cookie: string) => ({
    get: (p: string) => http().get(p).set('Cookie', cookie),
    post: (p: string) => http().post(p).set('Cookie', cookie),
  });

  async function newStudent(name: string) {
    const res = await as(admin)
      .post('/api/admin/students')
      .send({ names: [`${name} ${TAG}`], classId })
      .expect(201);
    const [cred] = res.body as StudentCredentials[];
    studentIds.push(cred.id);
    const login = await http()
      .post('/api/play/auth/login')
      .send({ username: cred.username, password: cred.password })
      .expect(200);
    return studentCookie(login);
  }

  /** Câu trả lời đúng của một câu, tra từ database. */
  async function rightAnswer(questionId: string) {
    const q = await prisma.question.findUniqueOrThrow({
      where: { id: questionId },
    });
    const g = toGradable(q);
    return g.correct ?? g.accepted[0];
  }

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
    ({ cookie: admin, cleanup: cleanupAdmin } = await loginAsTestAdmin(
      app,
      `${TAG}-admin`,
    ));
    const cls = await as(admin)
      .post('/api/admin/classes')
      .send({ name: `${TAG}9A`, grade: 9 })
      .expect(201);
    classId = cls.body.id;
    for (let i = 0; i < 6; i++) {
      await as(admin)
        .post('/api/admin/questions')
        .send({
          type: 'word_form',
          prompt: `He is very ___ (friend) ${TAG} ${i}.`,
          accepted: ['friendly'],
          grammarTag: TAG,
          explanation: 'Sau "very" cần tính từ.',
        })
        .expect(201);
    }
    student = await newStudent('Lan');
    other = await newStudent('Minh');
  });

  afterAll(async () => {
    await prisma.assignment.deleteMany({
      where: { title: { startsWith: TAG } },
    });
    await prisma.practiceSet.deleteMany({
      where: { studentId: { in: studentIds } },
    });
    await prisma.student.deleteMany({ where: { id: { in: studentIds } } });
    await prisma.classGroup.deleteMany({ where: { id: classId } });
    await prisma.question.deleteMany({ where: { grammarTag: TAG } });
    await cleanupAdmin();
    await app.close();
  });

  it('luyện một dạng: chấm từng câu ở máy chủ, không gửi đáp án trước', async () => {
    const before = (await as(student).get('/api/play/mastery').expect(200))
      .body as StudentMastery;
    expect(before.canPractice).toBe(true);
    expect(before.openPractice).toBeNull();
    expect(before.types.find((t) => t.type === 'word_form')).toMatchObject({
      total: 0,
      rate: null,
    });

    const set = (
      await as(student)
        .post('/api/play/practice')
        .send({ type: 'word_form' })
        .expect(201)
    ).body as PracticeView;
    expect(set.focusType).toBe('word_form');
    expect(set.items.length).toBeGreaterThanOrEqual(6);
    for (const it of set.items) {
      expect(it.question.type).toBe('word_form');
      expect(it.result).toBeNull();
      expect(it.question).not.toHaveProperty('accepted');
    }

    // Người khác không mở được lượt của em.
    await as(other).get(`/api/play/practice/${set.id}`).expect(404);

    // Câu đầu sai: thấy đáp án + giải thích. Gửi lại vẫn giữ kết quả lần đầu.
    const [first, ...rest] = set.items.map((i) => i.question.id);
    const wrong = (
      await as(student)
        .post(`/api/play/practice/${set.id}/answers`)
        .send({ questionId: first, response: 'friendship' })
        .expect(200)
    ).body as PracticeFeedback;
    expect(wrong.correct).toBe(false);
    expect(wrong.accepted.length).toBeGreaterThan(0);
    const again = (
      await as(student)
        .post(`/api/play/practice/${set.id}/answers`)
        .send({ questionId: first, response: await rightAnswer(first) })
        .expect(200)
    ).body as PracticeFeedback;
    expect(again.correct).toBe(false);

    // Câu không thuộc lượt, câu trả lời sai kiểu → từ chối.
    await as(student)
      .post(`/api/play/practice/${set.id}/answers`)
      .send({ questionId: 'nope', response: 'x' })
      .expect(400);
    await as(student)
      .post(`/api/play/practice/${set.id}/answers`)
      .send({ questionId: rest[0], response: 1 })
      .expect(400);

    const mid = (await as(student).get('/api/play/mastery').expect(200))
      .body as StudentMastery;
    expect(mid.openPractice).toEqual({
      id: set.id,
      answered: 1,
      total: set.items.length,
    });

    for (const qid of rest) {
      const r = (
        await as(student)
          .post(`/api/play/practice/${set.id}/answers`)
          .send({ questionId: qid, response: await rightAnswer(qid) })
          .expect(200)
      ).body as PracticeFeedback;
      expect(r.correct).toBe(true);
    }

    const done = (
      await as(student).get(`/api/play/practice/${set.id}`).expect(200)
    ).body as PracticeView;
    expect(done.finishedAt).not.toBeNull();
    expect(done.items.every((i) => i.result !== null)).toBe(true);

    const after = (await as(student).get('/api/play/mastery').expect(200))
      .body as StudentMastery;
    expect(after.openPractice).toBeNull();
    const n = set.items.length;
    expect(after.types.find((t) => t.type === 'word_form')).toMatchObject({
      total: n,
      recentCorrect: Math.min(n, 15) - 1,
    });
    // Ngân hàng thật có thể chen câu khác vào lượt: chỉ đòi điểm ngữ pháp khi đủ câu của TAG.
    const tagged = await prisma.question.count({
      where: {
        id: { in: set.items.map((i) => i.question.id) },
        grammarTag: TAG,
      },
    });
    if (tagged >= 5)
      expect(after.tags.find((t) => t.tag === TAG)).toBeDefined();
  });

  it('giáo viên thấy bảng lớp × dạng bài', async () => {
    const res = (
      await as(admin).get(`/api/admin/mastery?classId=${classId}`).expect(200)
    ).body as ClassMastery;
    expect(res.classGroup.name).toBe(`${TAG}9A`);
    expect(res.types).toContain('word_form');
    expect(res.students).toHaveLength(2);
    const lan = res.students.find((s) => s.displayName.startsWith('Lan'))!;
    const minh = res.students.find((s) => s.displayName.startsWith('Minh'))!;
    expect(lan.cells.word_form!.total).toBeGreaterThanOrEqual(6);
    expect(lan.cells.word_form!.rate).not.toBeNull();
    expect(minh.cells.word_form).toMatchObject({ total: 0, rate: null });
    expect(res.totals.word_form!.recent).toBe(lan.cells.word_form!.recent);

    await as(admin).get('/api/admin/mastery').expect(400);
    await as(admin).get('/api/admin/mastery?classId=nope').expect(404);
  });

  it('giao bài luyện một dạng: tính lượt luyện dạng đó từ lúc giao, đủ % thì xong', async () => {
    const created = (
      await as(admin)
        .post('/api/admin/assignments')
        .send({
          title: `${TAG} luyện word form`,
          kind: 'practice',
          practiceType: 'word_form',
          minPercent: 70,
          classIds: [classId],
          dueAt: new Date(Date.now() + 86_400_000).toISOString(),
          // Trường của loại khác bị bỏ.
          examId: 'ignored',
        })
        .expect(201)
    ).body as AssignmentDetail;
    expect(created.target).toEqual({
      kind: 'practice',
      type: 'word_form',
      minPercent: 70,
    });
    // Lượt luyện làm trước khi giao không tính.
    expect(created.doneCount).toBe(0);

    const mine = (await as(student).get('/api/play/assignments').expect(200))
      .body as PlayAssignment[];
    const a = mine.find((x) => x.id === created.id)!;
    expect(a.status).toBe('todo');
    expect(a.open).toEqual({ kind: 'practice', type: 'word_form' });

    const set = (
      await as(student)
        .post('/api/play/practice')
        .send({ type: 'word_form' })
        .expect(201)
    ).body as PracticeView;
    // Bấm lần nữa khi đang làm dở → mở lại đúng lượt đó.
    const again = (
      await as(student)
        .post('/api/play/practice')
        .send({ type: 'word_form' })
        .expect(201)
    ).body as PracticeView;
    expect(again.id).toBe(set.id);

    for (const it of set.items)
      await as(student)
        .post(`/api/play/practice/${set.id}/answers`)
        .send({
          questionId: it.question.id,
          response: await rightAnswer(it.question.id),
        })
        .expect(200);

    const after = (await as(student).get('/api/play/assignments').expect(200))
      .body as PlayAssignment[];
    expect(after.find((x) => x.id === created.id)).toMatchObject({
      status: 'done',
      best: 100,
    });
    const detail = (
      await as(admin).get(`/api/admin/assignments/${created.id}`).expect(200)
    ).body as AssignmentDetail;
    expect(detail.doneCount).toBe(1);
    expect(detail.studentCount).toBe(2);

    // Thiếu dạng bài → báo lỗi.
    await as(admin)
      .post('/api/admin/assignments')
      .send({
        title: `${TAG} thiếu dạng`,
        kind: 'practice',
        forAll: true,
        dueAt: new Date(Date.now() + 86_400_000).toISOString(),
      })
      .expect(400);
  });
});
