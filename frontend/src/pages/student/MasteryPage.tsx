import {
  MASTERY_MIN_ANSWERS,
  QUESTION_TYPE_INFO,
  type QuestionType,
  type TypeMastery,
} from '@novel/shared';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Loader2,
  Target,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import { useMyMastery, useStartPractice } from '../../hooks/useMastery';
import { errorMessage } from '../../services/api';
import { rateTone, ratePercent } from '../../utils/mastery';

/** "Em hay sai dạng nào": tỉ lệ đúng theo dạng bài, và lối vào "Luyện dạng yếu". */
export function MasteryPage() {
  const { data, isPending, error } = useMyMastery();
  const start = useStartPractice();
  const navigate = useNavigate();

  const practise = (type: QuestionType | null) =>
    start.mutate(type, {
      onSuccess: (view) => navigate(`/practice/${view.id}`),
    });

  if (isPending)
    return (
      <Loader2 aria-label="Đang tải" className="mx-auto size-8 animate-spin" />
    );
  if (error) return <p className="text-tomato">{errorMessage(error)}</p>;

  const weakest = data.types
    .filter((t) => t.rate !== null && t.rate < 1)
    .slice(0, 3);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8">
      <section className="sticker flex flex-col gap-4 bg-white p-6 sm:p-8">
        <div className="flex items-center gap-4">
          <span
            aria-hidden
            className="sticker grid size-14 shrink-0 place-items-center bg-tomato"
          >
            <Target className="size-7" strokeWidth={2.5} />
          </span>
          <div>
            <h1 className="font-display text-3xl leading-tight font-extrabold">
              Em hay sai dạng nào?
            </h1>
            <p className="text-ink/70">
              Tính trên những câu em làm gần đây trong game, đề và bài luyện.
            </p>
          </div>
        </div>

        {weakest.length > 0 && (
          <p className="text-lg">
            Em cần ôn thêm:{' '}
            <strong>
              {weakest.map((t) => QUESTION_TYPE_INFO[t.type].label).join(', ')}
            </strong>
            .
          </p>
        )}

        {start.error && (
          <p role="alert" className="text-tomato">
            {errorMessage(start.error)}
          </p>
        )}

        {!data.canPractice ? (
          <p className="text-ink/70">
            Thầy cô chưa thêm câu hỏi để luyện. Em quay lại sau nhé!
          </p>
        ) : (
          <div className="flex flex-wrap gap-3">
            {data.openPractice && (
              <button
                type="button"
                onClick={() => navigate(`/practice/${data.openPractice!.id}`)}
                className="sticker pressable inline-flex items-center gap-2 bg-sky px-5 py-3 font-display text-xl font-bold"
              >
                Làm tiếp ({data.openPractice.answered}/{data.openPractice.total}
                )
              </button>
            )}
            <button
              type="button"
              disabled={start.isPending}
              onClick={() => practise(null)}
              className="sticker pressable inline-flex items-center gap-2 bg-mint px-5 py-3 font-display text-xl font-bold disabled:opacity-60"
            >
              Luyện dạng yếu
              <ArrowRight aria-hidden className="size-5" strokeWidth={2.5} />
            </button>
          </div>
        )}
      </section>

      <section aria-labelledby="by-type">
        <h2 id="by-type" className="font-display text-2xl font-extrabold">
          Theo dạng bài
        </h2>
        <ul className="mt-4 flex flex-col gap-3">
          {data.types.map((m) => (
            <TypeRow
              key={m.type}
              m={m}
              disabled={!data.canPractice || start.isPending}
              onPractise={() => practise(m.type)}
            />
          ))}
        </ul>
      </section>

      {data.tags.length > 0 && (
        <section aria-labelledby="by-tag">
          <h2 id="by-tag" className="font-display text-2xl font-extrabold">
            Điểm ngữ pháp
          </h2>
          <ul className="sticker mt-4 divide-y-2 divide-ink/10 bg-white">
            {data.tags.map((t) => (
              <li
                key={t.tag}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <span className="min-w-0 truncate font-medium">{t.tag}</span>
                <RateBar rate={t.rate} className="w-32 shrink-0" />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function TypeRow({
  m,
  disabled,
  onPractise,
}: {
  m: TypeMastery;
  disabled: boolean;
  onPractise: () => void;
}) {
  const label = QUESTION_TYPE_INFO[m.type].label;
  const trend =
    m.rate !== null && m.previousRate !== null
      ? Math.round((m.rate - m.previousRate) * 100)
      : null;
  return (
    <li className="sticker flex flex-col gap-2 bg-white px-4 py-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-display text-xl font-bold">{label}</p>
          <p className="text-sm text-ink/65">
            {m.rate === null
              ? m.total === 0
                ? 'Em chưa làm câu nào'
                : `Chưa đủ dữ liệu: em mới làm ${m.total}/${MASTERY_MIN_ANSWERS} câu`
              : `Đúng ${m.recentCorrect}/${m.recent} câu gần nhất`}
            {trend !== null && trend !== 0 && (
              <span
                className={`ml-2 inline-flex items-center font-semibold ${trend > 0 ? 'text-[#1a7f4b]' : 'text-[#b42318]'}`}
              >
                {trend > 0 ? (
                  <ArrowUpRight aria-hidden className="size-4" />
                ) : (
                  <ArrowDownRight aria-hidden className="size-4" />
                )}
                {trend > 0 ? 'tăng' : 'giảm'} {Math.abs(trend)}%
              </span>
            )}
          </p>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={onPractise}
          aria-label={`Luyện dạng ${label}`}
          className="sticker pressable shrink-0 bg-sun px-4 py-1.5 font-display text-lg font-bold disabled:opacity-50"
        >
          Luyện
        </button>
      </div>
      {m.rate !== null && <RateBar rate={m.rate} />}
    </li>
  );
}

function RateBar({
  rate,
  className = '',
}: {
  rate: number | null;
  className?: string;
}) {
  if (rate === null) return null;
  const p = ratePercent(rate);
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      <span className="h-3 flex-1 overflow-hidden rounded-full border-2 border-ink bg-white">
        <span
          className={`block h-full ${rateTone(rate)}`}
          style={{ width: `${p}%` }}
        />
      </span>
      <span className="w-11 text-right font-semibold tabular-nums">{p}%</span>
    </span>
  );
}
