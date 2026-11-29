import { toOriginalResponse, type QuestionPublic } from '@novel/shared';
import { describe, expect, it } from 'vitest';
import { shufflePracticeQuestion, toShownFeedback } from './mastery';

const mcq: QuestionPublic = {
  id: 'q1',
  type: 'mcq',
  prompt: 'She ___ to school.',
  hint: null,
  options: ['go', 'goes', 'going', 'gone'],
  passageId: null,
};

describe('câu luyện đã trộn lựa chọn', () => {
  it('đổi câu trả lời về thứ tự gốc và tô đúng lựa chọn em thấy', () => {
    // random = 0 luôn → hoán vị cố định, khác thứ tự gốc.
    const sq = shufflePracticeQuestion(mcq, () => 0);
    expect(sq.order).not.toBeNull();
    const shownIdx = sq.shown.options.indexOf('goes');
    expect(toOriginalResponse('mcq', shownIdx, sq.order)).toBe(1);

    const fb = toShownFeedback(sq, {
      correct: false,
      correctIndex: 1,
      accepted: [],
      explanation: 'Chủ ngữ số ít',
    });
    expect(fb.correctIndex).toBe(shownIdx);
    expect(fb.answer).toBe(`${'ABCD'[shownIdx]}. goes`);
  });

  it('câu gõ hiện các đáp án chấp nhận', () => {
    const sq = shufflePracticeQuestion({
      ...mcq,
      type: 'word_form',
      options: [],
    });
    expect(sq.order).toBeNull();
    expect(
      toShownFeedback(sq, {
        correct: true,
        correctIndex: null,
        accepted: ['friendly', 'friendlier'],
        explanation: null,
      }).answer,
    ).toBe('friendly / friendlier');
  });
});
