/**
 * Vững mọi dạng bài (C5 — docs/PLAN-CAP2.md).
 * Tỉ lệ đúng của em theo dạng bài / điểm ngữ pháp và cách chọn câu cho "Luyện dạng yếu".
 * Hàm thuần: máy chủ gọi, unit test chạy không cần database.
 */
import { z } from 'zod';
import type { QuestionPublic, QuestionType } from './questions.js';
import { QUESTION_TYPES } from './questions.js';
import { questionResponseSchema } from './exams.js';

/** Tỉ lệ đúng tính trên bấy nhiêu câu gần nhất của mỗi dạng — để em thấy mình tiến bộ. */
export const MASTERY_WINDOW = 15;
/** Ít hơn bấy nhiêu câu thì "chưa đủ dữ liệu". */
export const MASTERY_MIN_ANSWERS = 5;
/** Số câu một lượt "Luyện dạng yếu". */
export const PRACTICE_SIZE = 12;
/** Một lượt luyện chỉ lấy tối đa bấy nhiêu câu của một dạng (khi luyện dạng yếu chung). */
export const PRACTICE_PER_TYPE = 3;
/** Dạng chưa đủ dữ liệu được coi yếu cỡ này (0–1), để em được thử. */
const UNTRIED_WEAKNESS = 0.6;
/** Lượt luyện làm dở quá lâu thì không vào lại được nữa. */
export const PRACTICE_MAX_AGE_MS = 24 * 3600_000;

/** Một câu em đã làm (game, đề, luyện tập) — đã chấm. */
export interface AnswerRecord {
  type: QuestionType;
  grammarTag: string | null;
  correct: boolean;
  at: Date | string;
}

/** Số câu gần nhất + số câu đúng trong đó. */
export interface MasteryCounts {
  /** Tổng số câu em đã làm. */
  total: number;
  /** Số câu tính tỉ lệ (tối đa MASTERY_WINDOW câu gần nhất). */
  recent: number;
  recentCorrect: number;
  /** 0–1; null = chưa đủ dữ liệu. */
  rate: number | null;
  /** Tỉ lệ của nhóm câu trước đó (để so tiến bộ); null = chưa có. */
  previousRate: number | null;
}

export interface TypeMastery extends MasteryCounts {
  type: QuestionType;
}

export interface TagMastery extends MasteryCounts {
  tag: string;
}

const rateOf = (rows: readonly { correct: boolean }[]) =>
  rows.length >= MASTERY_MIN_ANSWERS
    ? rows.filter((r) => r.correct).length / rows.length
    : null;

/** Tính trên các câu của một nhóm (một dạng / một điểm ngữ pháp). */
export function masteryCounts(
  rows: readonly { correct: boolean; at: Date | string }[],
): MasteryCounts {
  const sorted = [...rows].sort(
    (a, b) => new Date(b.at).getTime() - new Date(a.at).getTime(),
  );
  const recent = sorted.slice(0, MASTERY_WINDOW);
  const previous = sorted.slice(MASTERY_WINDOW, MASTERY_WINDOW * 2);
  return {
    total: rows.length,
    recent: recent.length,
    recentCorrect: recent.filter((r) => r.correct).length,
    rate: rateOf(recent),
    previousRate: rateOf(previous),
  };
}

/** Độ "yếu" của một dạng (0–1) để xếp thứ tự ưu tiên luyện. */
export const weakness = (m: Pick<MasteryCounts, 'rate'>) =>
  m.rate === null ? UNTRIED_WEAKNESS : 1 - m.rate;

/** Dạng yếu trước; cùng mức thì dạng nhiều câu hơn trước (chắc chắn hơn), rồi theo thứ tự dạng. */
const byWeakness = (a: TypeMastery, b: TypeMastery) =>
  weakness(b) - weakness(a) ||
  b.total - a.total ||
  QUESTION_TYPES.indexOf(a.type) - QUESTION_TYPES.indexOf(b.type);

/**
 * Tỉ lệ đúng theo dạng bài. Hiện mọi dạng có trong ngân hàng (`availableTypes`) — kể cả dạng em
 * chưa làm — và mọi dạng em đã làm. Dạng yếu nhất đứng đầu.
 */
export function masteryByType(
  records: readonly AnswerRecord[],
  availableTypes: readonly QuestionType[],
): TypeMastery[] {
  const types = new Set<QuestionType>(availableTypes);
  for (const r of records) types.add(r.type);
  return [...types]
    .map((type) => ({
      type,
      ...masteryCounts(records.filter((r) => r.type === type)),
    }))
    .sort(byWeakness);
}

/** Điểm ngữ pháp đủ dữ liệu, yếu nhất trước. */
export function masteryByTag(
  records: readonly AnswerRecord[],
  limit = 8,
): TagMastery[] {
  const groups = new Map<string, AnswerRecord[]>();
  for (const r of records) {
    const tag = r.grammarTag?.trim();
    if (!tag) continue;
    const key = tag.toLowerCase();
    const list = groups.get(key) ?? [];
    if (list.length === 0) groups.set(key, list);
    list.push({ ...r, grammarTag: tag });
  }
  return [...groups.values()]
    .map((rows) => ({ tag: rows[0].grammarTag!, ...masteryCounts(rows) }))
    .filter((m) => m.rate !== null)
    .sort((a, b) => a.rate! - b.rate! || b.total - a.total)
    .slice(0, limit);
}

// ───────────── Chọn câu cho "Luyện dạng yếu" ─────────────

export interface PracticeCandidate {
  id: string;
  type: QuestionType;
  /** Lần gần nhất em làm câu này: đúng / sai / chưa làm. */
  lastCorrect: boolean | null;
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Trong một dạng: câu em từng sai trước, rồi câu chưa làm, rồi câu đã đúng. */
function orderWithinType(
  list: readonly PracticeCandidate[],
  random: () => number,
): PracticeCandidate[] {
  const rank = (c: PracticeCandidate) =>
    c.lastCorrect === false ? 0 : c.lastCorrect === null ? 1 : 2;
  return [0, 1, 2].flatMap((r) =>
    shuffled(
      list.filter((c) => rank(c) === r),
      random,
    ),
  );
}

/**
 * Chọn câu cho một lượt luyện.
 * - Có `focusType`: chỉ lấy câu dạng đó.
 * - Không có: lấy từ các dạng yếu nhất (mỗi dạng tối đa PRACTICE_PER_TYPE câu), thiếu thì lấy
 *   thêm ở các dạng kế tiếp. Dạng em đã vững (đúng 100%) chỉ dùng khi không còn câu nào khác.
 * Thứ tự cuối cùng được trộn để em gặp các dạng xen kẽ.
 */
export function pickPracticeQuestions(
  mastery: readonly TypeMastery[],
  pool: readonly PracticeCandidate[],
  opts: {
    size?: number;
    focusType?: QuestionType | null;
    random?: () => number;
  } = {},
): string[] {
  const size = opts.size ?? PRACTICE_SIZE;
  const random = opts.random ?? Math.random;

  if (opts.focusType) {
    const list = pool.filter((c) => c.type === opts.focusType);
    return orderWithinType(list, random)
      .slice(0, size)
      .map((c) => c.id);
  }

  const byType = new Map<QuestionType, PracticeCandidate[]>();
  for (const c of pool) {
    const list = byType.get(c.type) ?? [];
    if (list.length === 0) byType.set(c.type, list);
    list.push(c);
  }
  const known = new Map(mastery.map((m) => [m.type, m]));
  // Dạng yếu trước; các dạng yếu ngang nhau (vd: em chưa làm dạng nào) thì bốc thăm, để
  // lượt nào cũng có thể gặp dạng khác chứ không luôn là mấy dạng đầu danh sách.
  const draw = new Map([...byType.keys()].map((t) => [t, random()]));
  const weakOf = (t: QuestionType) => weakness(known.get(t) ?? emptyMastery(t));
  const types = [...byType.keys()].sort(
    (a, b) => weakOf(b) - weakOf(a) || draw.get(a)! - draw.get(b)!,
  );
  const queues = new Map(
    types.map((t) => [t, orderWithinType(byType.get(t)!, random)]),
  );

  const picked: string[] = [];
  const take = (t: QuestionType, n: number) => {
    const q = queues.get(t)!;
    while (n-- > 0 && q.length > 0 && picked.length < size)
      picked.push(q.shift()!.id);
  };
  const weak = types.filter((t) => weakOf(t) > 0);
  for (const t of weak) take(t, PRACTICE_PER_TYPE);
  // Còn thiếu: lấy thêm ở dạng yếu trước, cuối cùng mới tới dạng đã vững.
  for (const t of [...weak, ...types.filter((t) => !weak.includes(t))])
    take(t, size);

  return shuffled(picked, random);
}

const emptyMastery = (type: QuestionType): TypeMastery => ({
  type,
  total: 0,
  recent: 0,
  recentCorrect: 0,
  rate: null,
  previousRate: null,
});

// ───────────── API học sinh ─────────────

export const startPracticeSchema = z.object({
  /** Luyện riêng một dạng; bỏ trống = máy chọn dạng yếu. */
  type: z.enum(QUESTION_TYPES).nullish(),
});
export type StartPracticeRequest = z.input<typeof startPracticeSchema>;

export const practiceAnswerSchema = z.object({
  questionId: z.string().min(1).max(40),
  /** Theo thứ tự lựa chọn gốc (máy em tự trộn rồi đổi lại). */
  response: questionResponseSchema,
});
export type PracticeAnswerRequest = z.infer<typeof practiceAnswerSchema>;

/** Máy chủ chấm xong một câu luyện. Vị trí theo thứ tự lựa chọn gốc. */
export interface PracticeFeedback {
  correct: boolean;
  correctIndex: number | null;
  accepted: string[];
  explanation: string | null;
}

export interface PracticeItem {
  question: QuestionPublic;
  /** null = chưa làm. */
  result: (PracticeFeedback & { response: unknown }) | null;
}

export interface PracticeView {
  id: string;
  /** Dạng em chọn luyện riêng; null = dạng yếu do máy chọn. */
  focusType: QuestionType | null;
  startedAt: string;
  finishedAt: string | null;
  items: PracticeItem[];
  passages: Record<string, { title: string; text: string }>;
}

export interface StudentMastery {
  types: TypeMastery[];
  tags: TagMastery[];
  /** Ngân hàng có câu cho em luyện không. */
  canPractice: boolean;
  /** Lượt luyện đang làm dở (vào lại làm tiếp). */
  openPractice: { id: string; answered: number; total: number } | null;
}

// ───────────── Bảng lớp × dạng bài cho giáo viên ─────────────

export const classMasteryQuerySchema = z.object({
  classId: z.string().min(1).max(40),
});

export type MasteryCell = Pick<
  MasteryCounts,
  'total' | 'recent' | 'recentCorrect' | 'rate'
>;

export interface ClassMastery {
  classGroup: { id: string; name: string; grade: number };
  /** Các cột: dạng có trong ngân hàng hoặc có em đã làm. */
  types: QuestionType[];
  students: Array<{
    id: string;
    displayName: string;
    username: string;
    cells: Partial<Record<QuestionType, MasteryCell>>;
  }>;
  /** Cả lớp: cộng các câu gần nhất của từng em. */
  totals: Partial<Record<QuestionType, MasteryCell>>;
  tags: TagMastery[];
}

/** Cộng ô của nhiều em thành ô của cả lớp. */
export function sumCells(cells: readonly MasteryCell[]): MasteryCell {
  const recent = cells.reduce((s, c) => s + c.recent, 0);
  const recentCorrect = cells.reduce((s, c) => s + c.recentCorrect, 0);
  return {
    total: cells.reduce((s, c) => s + c.total, 0),
    recent,
    recentCorrect,
    rate: recent >= MASTERY_MIN_ANSWERS ? recentCorrect / recent : null,
  };
}

export type PracticeErrorCode =
  'practice_unavailable' | 'practice_finished' | 'practice_expired';
