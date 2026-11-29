import { QUESTION_TYPE_INFO } from '@novel/shared';
import { Target } from 'lucide-react';
import { Link } from 'react-router';
import { useMyMastery } from '../../hooks/useMastery';
import { useLearner, useStudentMe } from '../../hooks/useStudentSession';

/** Trang chủ (cấp 2): lối vào "Em hay sai dạng nào" kèm dạng em đang yếu nhất. */
export function MasteryShelf() {
  const { data: me } = useStudentMe();
  const learner = useLearner();
  const enabled = !!me && learner.stage === 'secondary';
  const { data } = useMyMastery(enabled);
  if (!enabled || !data?.canPractice) return null;

  const weak = data.types
    .filter((t) => t.rate !== null && t.rate < 1)
    .slice(0, 2)
    .map((t) => QUESTION_TYPE_INFO[t.type].label);
  const line = data.openPractice
    ? `Bài luyện đang làm dở: ${data.openPractice.answered}/${data.openPractice.total} câu`
    : weak.length > 0
      ? `Em cần ôn: ${weak.join(', ')}`
      : 'Xem em vững dạng nào, luyện dạng còn yếu';

  return (
    <Link
      to="/practice"
      className="sticker pressable flex items-center gap-4 bg-white p-4"
    >
      <span
        aria-hidden
        className="sticker grid size-14 shrink-0 place-items-center bg-tomato"
      >
        <Target className="size-7" strokeWidth={2.5} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-display text-2xl font-extrabold">
          Luyện dạng yếu
        </span>
        <span className="block text-ink/75">{line}</span>
      </span>
    </Link>
  );
}
