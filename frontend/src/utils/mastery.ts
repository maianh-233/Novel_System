import {
  answerText,
  buildAttemptOrder,
  displayedOptions,
  type PracticeFeedback,
  type QuestionPublic,
} from '@novel/shared';
import type { QuestionFeedback } from '../components/question/QuestionView';

export const ratePercent = (rate: number) => Math.round(rate * 100);

/** Màu thanh tỉ lệ đúng: đỏ dưới 50%, vàng dưới 75%, xanh từ 75%. */
export const rateTone = (rate: number) =>
  rate < 0.5 ? 'bg-tomato' : rate < 0.75 ? 'bg-sun' : 'bg-mint';

/** Câu luyện đã trộn lựa chọn cho em (máy chủ chấm theo thứ tự gốc). */
export interface ShownPracticeQuestion {
  shown: QuestionPublic;
  /** options[vị trí hiển thị] = vị trí gốc; null = giữ nguyên. */
  order: number[] | null;
}

export function shufflePracticeQuestion(
  q: QuestionPublic,
  random: () => number = Math.random,
): ShownPracticeQuestion {
  const order = buildAttemptOrder(
    [
      {
        id: 'practice',
        items: [{ id: q.id, type: q.type, optionCount: q.options.length }],
      },
    ],
    true,
    random,
  ).sections[0].items[0].options;
  return {
    order,
    shown: { ...q, options: displayedOptions(q.options, order) },
  };
}

/** Kết quả máy chủ (theo thứ tự gốc) → phần hiện cho em (theo thứ tự em thấy). */
export function toShownFeedback(
  sq: ShownPracticeQuestion,
  f: PracticeFeedback,
): QuestionFeedback {
  const correctIndex =
    f.correctIndex === null
      ? null
      : sq.order
        ? sq.order.indexOf(f.correctIndex)
        : f.correctIndex;
  return {
    correct: f.correct,
    answer: answerText({
      type: sq.shown.type,
      options: sq.shown.options,
      correct: correctIndex,
      accepted: f.accepted,
    }),
    explanation: f.explanation,
    correctIndex,
  };
}
