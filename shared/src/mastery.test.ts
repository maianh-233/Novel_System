import { describe, expect, it } from 'vitest';
import {
  MASTERY_MIN_ANSWERS,
  MASTERY_WINDOW,
  PRACTICE_PER_TYPE,
  masteryByTag,
  masteryByType,
  masteryCounts,
  pickPracticeQuestions,
  sumCells,
  type AnswerRecord,
  type PracticeCandidate,
} from './mastery.js';
import type { QuestionType } from './questions.js';

/** Câu thứ i (i càng lớn càng mới). */
const at = (i: number) => new Date(Date.UTC(2026, 10, 1, 0, i));
const rec = (
  type: QuestionType,
  pattern: string,
  grammarTag: string | null = null,
  start = 0,
): AnswerRecord[] =>
  [...pattern].map((c, i) => ({
    type,
    grammarTag,
    correct: c === '1',
    at: at(start + i),
  }));

/** Trộn kiểu "không trộn" để kết quả cố định. */
const noShuffle = () => 0.999999;

describe('masteryCounts', () => {
  it('chưa đủ câu thì chưa có tỉ lệ', () => {
    const m = masteryCounts(rec('mcq', '1111'));
    expect(m).toMatchObject({ total: 4, recent: 4, rate: null });
  });

  it('tính trên các câu gần nhất, và so với nhóm câu trước đó', () => {
    // 15 câu cũ sai hết, 15 câu mới đúng hết → em đã tiến bộ.
    const rows = rec(
      'mcq',
      '0'.repeat(MASTERY_WINDOW) + '1'.repeat(MASTERY_WINDOW),
    );
    const m = masteryCounts(rows);
    expect(m.total).toBe(MASTERY_WINDOW * 2);
    expect(m.recent).toBe(MASTERY_WINDOW);
    expect(m.rate).toBe(1);
    expect(m.previousRate).toBe(0);
  });

  it('không phụ thuộc thứ tự đưa vào', () => {
    const rows = rec('mcq', '0000011111').reverse();
    expect(masteryCounts(rows).rate).toBe(0.5);
  });
});

describe('masteryByType', () => {
  it('hiện cả dạng chưa làm, dạng yếu nhất đứng đầu', () => {
    const records = [
      ...rec('mcq', '1111111111'),
      ...rec('word_form', '1000000'),
    ];
    const list = masteryByType(records, ['mcq', 'word_form', 'reorder']);
    expect(list.map((m) => m.type)).toEqual(['word_form', 'reorder', 'mcq']);
    expect(list.find((m) => m.type === 'reorder')).toMatchObject({
      total: 0,
      rate: null,
    });
  });

  it('dạng đã làm nhưng không còn trong ngân hàng vẫn hiện', () => {
    const list = masteryByType(rec('stress', '10101'), ['mcq']);
    expect(list.map((m) => m.type).sort()).toEqual(['mcq', 'stress']);
  });
});

describe('masteryByTag', () => {
  it('gộp điểm ngữ pháp không phân biệt hoa thường, bỏ nhóm chưa đủ câu', () => {
    const records = [
      ...rec('mcq', '000', 'Present simple'),
      ...rec('verb_form', '01', 'present simple', 10),
      ...rec('mcq', '11111', 'Passive', 20),
      ...rec('mcq', '0', 'Rare', 30),
    ];
    const tags = masteryByTag(records);
    expect(tags.map((t) => t.tag)).toEqual(['Present simple', 'Passive']);
    expect(tags[0]).toMatchObject({ total: 5, rate: 0.2 });
  });
});

describe('pickPracticeQuestions', () => {
  const pool = (type: QuestionType, n: number, last: boolean | null = null) =>
    Array.from({ length: n }, (_, i): PracticeCandidate => ({
      id: `${type}-${i}`,
      type,
      lastCorrect: last,
    }));

  it('ưu tiên dạng yếu, mỗi dạng tối đa vài câu, dạng đã vững để cuối', () => {
    const mastery = masteryByType(
      [
        ...rec('mcq', '1111111111'),
        ...rec('word_form', '0000000'),
        ...rec('reorder', '1100000'),
      ],
      ['mcq', 'word_form', 'reorder', 'stress'],
    );
    const ids = pickPracticeQuestions(
      mastery,
      [
        ...pool('mcq', 10),
        ...pool('word_form', 10),
        ...pool('reorder', 10),
        ...pool('stress', 10),
      ],
      { size: 3 * PRACTICE_PER_TYPE, random: noShuffle },
    );
    const count = (t: string) => ids.filter((id) => id.startsWith(t)).length;
    expect(ids).toHaveLength(3 * PRACTICE_PER_TYPE);
    expect(count('word_form')).toBe(PRACTICE_PER_TYPE);
    expect(count('reorder')).toBe(PRACTICE_PER_TYPE);
    expect(count('stress')).toBe(PRACTICE_PER_TYPE);
    expect(count('mcq')).toBe(0);
  });

  it('ngân hàng ít dạng thì lấy thêm câu ở dạng yếu cho đủ', () => {
    const ids = pickPracticeQuestions(
      masteryByType(rec('mcq', '1111111111'), ['mcq', 'word_form']),
      [...pool('mcq', 20), ...pool('word_form', 9)],
      { size: 12, random: noShuffle },
    );
    expect(ids.filter((id) => id.startsWith('word_form'))).toHaveLength(9);
    expect(ids.filter((id) => id.startsWith('mcq'))).toHaveLength(3);
  });

  it('trong một dạng, câu từng sai được hỏi lại trước câu đã đúng', () => {
    const ids = pickPracticeQuestions(
      [],
      [
        { id: 'right', type: 'mcq', lastCorrect: true },
        { id: 'new', type: 'mcq', lastCorrect: null },
        { id: 'wrong', type: 'mcq', lastCorrect: false },
      ],
      { size: 2, focusType: 'mcq', random: noShuffle },
    );
    expect(ids).toEqual(['wrong', 'new']);
  });

  it('luyện riêng một dạng chỉ lấy dạng đó', () => {
    const ids = pickPracticeQuestions(
      [],
      [...pool('mcq', 5), ...pool('stress', 5)],
      { focusType: 'stress' },
    );
    expect(ids).toHaveLength(5);
    expect(ids.every((id) => id.startsWith('stress'))).toBe(true);
  });

  it('không có câu nào trùng', () => {
    const ids = pickPracticeQuestions(
      [],
      [...pool('mcq', 3), ...pool('fill', 3)],
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(6);
  });
});

describe('sumCells', () => {
  it('cả lớp cộng câu của từng em', () => {
    expect(
      sumCells([
        { total: 20, recent: MASTERY_WINDOW, recentCorrect: 10, rate: 2 / 3 },
        { total: 2, recent: 2, recentCorrect: 0, rate: null },
      ]),
    ).toEqual({
      total: 22,
      recent: MASTERY_WINDOW + 2,
      recentCorrect: 10,
      rate: 10 / (MASTERY_WINDOW + 2),
    });
    expect(sumCells([]).rate).toBeNull();
    expect(MASTERY_MIN_ANSWERS).toBeGreaterThan(1);
  });
});

describe('pickPracticeQuestions — em chưa làm dạng nào', () => {
  it('các dạng ngang nhau được bốc thăm, không luôn là mấy dạng đầu', () => {
    const types: QuestionType[] = [
      'mcq',
      'stress',
      'word_form',
      'reorder',
      'error',
    ];
    const pool = types.flatMap((type) =>
      Array.from({ length: 5 }, (_, i) => ({
        id: `${type}-${i}`,
        type,
        lastCorrect: null,
      })),
    );
    const seen = new Set<string>();
    let seed = 1;
    const random = () =>
      ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let round = 0; round < 20; round++)
      for (const id of pickPracticeQuestions([], pool, { size: 6, random }))
        seen.add(id.split('-')[0]);
    expect([...seen].sort()).toEqual([...types].sort());
  });
});
