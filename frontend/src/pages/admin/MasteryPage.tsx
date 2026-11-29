import {
  MASTERY_MIN_ANSWERS,
  MASTERY_WINDOW,
  QUESTION_TYPE_INFO,
  type ClassMastery,
  type MasteryCell,
} from '@novel/shared';
import { NotebookPen, School, Target } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  EmptyState,
  ErrorNote,
  LoadingBlock,
  PageHeader,
} from '../../components/admin/ui';
import { useClasses } from '../../hooks/useClassesAdmin';
import { useClassMastery } from '../../hooks/useMastery';
import { errorMessage } from '../../services/api';
import { ratePercent } from '../../utils/mastery';

/** Nền ô theo tỉ lệ đúng: đỏ dưới 50%, vàng dưới 75%, xanh từ 75%. */
const cellTone = (rate: number) =>
  rate < 0.5 ? 'bg-tomato/25' : rate < 0.75 ? 'bg-sun/40' : 'bg-mint/30';

/** Bảng lớp × dạng bài: cả lớp và từng em hổng dạng nào. */
export function AdminMasteryPage() {
  const classes = useClasses();
  const active = (classes.data ?? []).filter((c) => !c.isArchived);
  const [picked, setPicked] = useState('');
  const classId = picked || active[0]?.id || '';
  const mastery = useClassMastery(classId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dạng bài"
        description={`Tỉ lệ đúng của từng em theo dạng bài, tính trên ${MASTERY_WINDOW} câu gần nhất mỗi dạng (game, đề và bài luyện). Số trong ngoặc là số câu em mới làm (chưa đủ ${MASTERY_MIN_ANSWERS} câu để tính).`}
        actions={
          <Link
            to="/admin/assignments"
            className="inline-flex items-center gap-1.5 rounded-lg border-2 border-admin-line bg-white px-3 py-1.5 text-sm font-medium hover:border-admin-accent"
          >
            <NotebookPen aria-hidden className="size-4" /> Giao bài tập
          </Link>
        }
      />

      {classes.isPending ? (
        <LoadingBlock />
      ) : classes.error ? (
        <ErrorNote>{errorMessage(classes.error)}</ErrorNote>
      ) : active.length === 0 ? (
        <EmptyState icon={School} title="Chưa có lớp nào">
          Tạo lớp và xếp học sinh vào lớp ở mục Lớp học.
        </EmptyState>
      ) : (
        <>
          <select
            aria-label="Chọn lớp"
            value={classId}
            onChange={(e) => setPicked(e.target.value)}
            className="rounded-lg border-2 border-admin-line bg-white px-2.5 py-1.5"
          >
            {active.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {mastery.isPending ? (
            <LoadingBlock />
          ) : mastery.error ? (
            <ErrorNote>{errorMessage(mastery.error)}</ErrorNote>
          ) : (
            <Matrix data={mastery.data} />
          )}
        </>
      )}
    </div>
  );
}

function Matrix({ data }: { data: ClassMastery }) {
  if (data.types.length === 0)
    return (
      <EmptyState icon={Target} title="Chưa có câu hỏi nào cho cấp học này">
        Thêm câu hỏi ở mục Câu hỏi để các em luyện.
      </EmptyState>
    );
  if (data.students.length === 0)
    return <EmptyState icon={School} title="Lớp chưa có học sinh" />;

  const weakest = data.types
    .map((t) => ({ t, c: data.totals[t]! }))
    .filter((x) => x.c.rate !== null && x.c.rate < 0.75)
    .sort((a, b) => a.c.rate! - b.c.rate!)
    .slice(0, 3);

  return (
    <div className="space-y-6">
      {weakest.length > 0 && (
        <p className="rounded-xl border border-admin-line bg-white px-4 py-3">
          Cả lớp yếu nhất:{' '}
          <strong>
            {weakest
              .map(
                (x) =>
                  `${QUESTION_TYPE_INFO[x.t].label} (${ratePercent(x.c.rate!)}%)`,
              )
              .join(', ')}
          </strong>
        </p>
      )}

      <div className="overflow-x-auto rounded-xl border border-admin-line bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-admin-line text-xs text-ink/60">
            <tr>
              <th className="sticky left-0 bg-white px-4 py-2.5 font-medium">
                Học sinh
              </th>
              {data.types.map((t) => (
                <th
                  key={t}
                  scope="col"
                  className="px-3 py-2.5 text-center font-medium whitespace-nowrap"
                >
                  {QUESTION_TYPE_INFO[t].label}
                  <Link
                    to={`/admin/assignments?practiceType=${t}`}
                    className="mt-0.5 block font-normal text-admin-accent hover:underline"
                    aria-label={`Giao bài luyện ${QUESTION_TYPE_INFO[t].label}`}
                  >
                    Giao bài
                  </Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-admin-line">
            <tr className="bg-admin-bg/60 font-semibold">
              <th scope="row" className="sticky left-0 bg-admin-bg px-4 py-2.5">
                Cả lớp
              </th>
              {data.types.map((t) => (
                <Cell key={t} cell={data.totals[t]} />
              ))}
            </tr>
            {data.students.map((s) => (
              <tr key={s.id}>
                <th
                  scope="row"
                  className="sticky left-0 bg-white px-4 py-2.5 font-normal"
                >
                  <Link
                    to={`/admin/students/${s.id}`}
                    className="font-medium text-admin-accent hover:underline"
                  >
                    {s.displayName}
                  </Link>
                </th>
                {data.types.map((t) => (
                  <Cell key={t} cell={s.cells[t]} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {data.tags.length > 0 && (
        <section aria-labelledby="tags" className="space-y-2">
          <h2 id="tags" className="font-semibold">
            Điểm ngữ pháp cả lớp hay sai
          </h2>
          <ul className="divide-y divide-admin-line rounded-xl border border-admin-line bg-white">
            {data.tags.map((t) => (
              <li
                key={t.tag}
                className="flex items-center justify-between gap-3 px-4 py-2.5"
              >
                <span>{t.tag}</span>
                <span className="tabular-nums">
                  {ratePercent(t.rate!)}% · {t.recentCorrect}/{t.recent} câu
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Cell({ cell }: { cell: MasteryCell | undefined }) {
  if (!cell || cell.rate === null)
    return (
      <td
        className="px-3 py-2.5 text-center text-ink/40"
        title={cell?.total ? `Mới làm ${cell.total} câu` : 'Chưa làm câu nào'}
      >
        {cell?.total ? `(${cell.total})` : '—'}
      </td>
    );
  return (
    <td
      className={`px-3 py-2.5 text-center tabular-nums ${cellTone(cell.rate)}`}
      title={`Đúng ${cell.recentCorrect}/${cell.recent} câu gần nhất`}
    >
      {ratePercent(cell.rate)}%
    </td>
  );
}
