import {
  QUESTION_TYPE_INFO,
  toOriginalResponse,
  type PracticeView,
  type QuestionResponse,
  type QuestionType,
} from '@novel/shared';
import { ArrowLeft, ArrowRight, Loader2, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  QuestionView,
  type QuestionFeedback,
} from '../../components/question/QuestionView';
import { isReady } from '../../games/shared/questionRound';
import {
  useAnswerPractice,
  usePractice,
  useStartPractice,
} from '../../hooks/useMastery';
import { errorMessage } from '../../services/api';
import { shufflePracticeQuestion, toShownFeedback } from '../../utils/mastery';

/** Một lượt "Luyện dạng yếu": từng câu, máy chủ chấm ngay, em thấy đáp án + giải thích. */
export function PracticePage() {
  const { id = '' } = useParams();
  const { data, isPending, error } = usePractice(id);
  if (isPending)
    return (
      <Loader2 aria-label="Đang tải" className="mx-auto size-8 animate-spin" />
    );
  if (error)
    return (
      <div className="mx-auto max-w-2xl">
        <p className="text-tomato">{errorMessage(error)}</p>
        <BackLink />
      </div>
    );
  // key: sang lượt mới thì bắt đầu lại từ đầu.
  return <Practice key={data.id} view={data} />;
}

function BackLink() {
  return (
    <Link
      to="/practice"
      className="mt-4 inline-flex items-center gap-1.5 font-medium text-ink/70 hover:text-ink"
    >
      <ArrowLeft aria-hidden className="size-4" /> Em hay sai dạng nào
    </Link>
  );
}

function Practice({ view }: { view: PracticeView }) {
  const shown = useMemo(
    () => view.items.map((it) => shufflePracticeQuestion(it.question)),
    [view.items],
  );
  // Kết quả từng câu (theo thứ tự lượt). Câu đã làm trước đó (vào lại) đã có sẵn.
  const [results, setResults] = useState<Array<boolean | null>>(() =>
    view.items.map((it) => it.result?.correct ?? null),
  );
  const firstOpen = results.findIndex((r) => r === null);
  const [index, setIndex] = useState(
    firstOpen === -1 ? view.items.length : firstOpen,
  );
  const [response, setResponse] = useState<QuestionResponse>(null);
  const [feedback, setFeedback] = useState<QuestionFeedback | null>(null);
  const answer = useAnswerPractice(view.id);
  const nextButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (feedback) nextButton.current?.focus();
  }, [feedback]);

  if (index >= view.items.length)
    return <Summary view={view} results={results} />;

  const item = view.items[index];
  const sq = shown[index];
  const passage = item.question.passageId
    ? view.passages[item.question.passageId]
    : null;
  const ready = isReady(sq.shown, response);
  const done = results.filter((r) => r !== null).length;

  const check = () => {
    if (feedback || !ready || answer.isPending) return;
    answer.mutate(
      {
        questionId: item.question.id,
        response: toOriginalResponse(sq.shown.type, response, sq.order),
      },
      {
        onSuccess: (f) => {
          setFeedback(toShownFeedback(sq, f));
          setResults((prev) =>
            prev.map((r, i) => (i === index ? f.correct : r)),
          );
        },
      },
    );
  };

  const next = () => {
    const after = results.findIndex((r, i) => i > index && r === null);
    setIndex(after === -1 ? view.items.length : after);
    setResponse(null);
    setFeedback(null);
    answer.reset();
  };

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <span className="font-display text-lg font-bold">
          Câu {index + 1}/{view.items.length}
        </span>
        <span className="sticker bg-sun px-3 py-0.5 text-sm font-semibold">
          {QUESTION_TYPE_INFO[item.question.type].label}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Tiến độ"
        aria-valuemin={0}
        aria-valuemax={view.items.length}
        aria-valuenow={done}
        className="h-3 overflow-hidden rounded-full border-2 border-ink bg-white"
      >
        <span
          className="block h-full bg-mint transition-[width]"
          style={{ width: `${(done / view.items.length) * 100}%` }}
        />
      </div>

      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          check();
        }}
      >
        <QuestionView
          key={item.question.id}
          question={sq.shown}
          passage={passage}
          response={response}
          onChange={(v) => !feedback && setResponse(v)}
          feedback={feedback}
        />
        {answer.error && (
          <p role="alert" className="text-tomato">
            {errorMessage(answer.error)}
          </p>
        )}
        {!feedback && (
          <button
            type="submit"
            disabled={!ready || answer.isPending}
            className="sticker pressable self-end bg-sky px-6 py-3 font-display text-xl font-bold disabled:opacity-50"
          >
            Kiểm tra
          </button>
        )}
      </form>

      {feedback && (
        <button
          ref={nextButton}
          type="button"
          onClick={next}
          className="sticker pressable inline-flex items-center gap-2 self-end bg-mint px-6 py-3 font-display text-xl font-bold"
        >
          {results.some((r) => r === null) ? 'Câu tiếp' : 'Xem kết quả'}
          <ArrowRight aria-hidden className="size-5" strokeWidth={2.5} />
        </button>
      )}
    </div>
  );
}

function Summary({
  view,
  results,
}: {
  view: PracticeView;
  results: Array<boolean | null>;
}) {
  const start = useStartPractice();
  const navigate = useNavigate();
  const correct = results.filter((r) => r === true).length;
  const byType = new Map<QuestionType, { right: number; total: number }>();
  view.items.forEach((it, i) => {
    const t = byType.get(it.question.type) ?? { right: 0, total: 0 };
    t.total += 1;
    if (results[i]) t.right += 1;
    byType.set(it.question.type, t);
  });

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <section className="sticker bg-white p-6 text-center sm:p-8">
        <p className="text-ink/70">Em làm đúng</p>
        <p className="font-display text-5xl font-extrabold tabular-nums">
          {correct}/{view.items.length}
        </p>
        <ul className="mt-5 flex flex-col gap-2 text-left">
          {[...byType].map(([type, t]) => (
            <li
              key={type}
              className="flex items-center justify-between rounded-xl bg-ink/5 px-4 py-2"
            >
              <span className="font-medium">
                {QUESTION_TYPE_INFO[type].label}
              </span>
              <span className="font-semibold tabular-nums">
                {t.right}/{t.total}
              </span>
            </li>
          ))}
        </ul>
      </section>
      {start.error && (
        <p role="alert" className="text-tomato">
          {errorMessage(start.error)}
        </p>
      )}
      <div className="flex flex-wrap justify-center gap-3">
        <button
          type="button"
          disabled={start.isPending}
          onClick={() =>
            start.mutate(view.focusType, {
              onSuccess: (v) => navigate(`/practice/${v.id}`),
            })
          }
          className="sticker pressable inline-flex items-center gap-2 bg-mint px-5 py-3 font-display text-xl font-bold disabled:opacity-60"
        >
          <RotateCcw aria-hidden className="size-5" strokeWidth={2.5} />
          {view.focusType
            ? `Luyện tiếp ${QUESTION_TYPE_INFO[view.focusType].label}`
            : 'Luyện tiếp dạng yếu'}
        </button>
        <Link
          to="/practice"
          className="sticker pressable inline-flex items-center gap-2 bg-white px-5 py-3 font-display text-xl font-bold"
        >
          Xem các dạng bài
        </Link>
      </div>
    </div>
  );
}
