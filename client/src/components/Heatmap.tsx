import type { DaySeriesPoint } from '../api/types';
import { formatDate } from '../lib/format';

function intensityClass(total: number): string {
  if (total <= 0) return 'bg-[#F2F2F0] dark:bg-[#262624]';
  if (total <= 2) return 'bg-[#FCDCD1] dark:bg-[#4A2518]';
  if (total <= 5) return 'bg-[#F6B097] dark:bg-[#7A3820]';
  if (total <= 9) return 'bg-[#EF845F] dark:bg-[#B24924]';
  return 'bg-[#E85A2A] dark:bg-[#F06A3C]';
}

const DAY_LABELS = ['Sun', '', 'Tue', '', 'Thu', '', 'Sat'];

export function Heatmap({ data }: { data: DaySeriesPoint[] }) {
  if (!data.length) return null;

  const weeks: DaySeriesPoint[][] = [];
  for (let i = 0; i < data.length; i += 7) {
    weeks.push(data.slice(i, i + 7));
  }

  return (
    <div className="overflow-x-auto pb-1">
      <div className="inline-flex gap-2">
        <div className="flex flex-col justify-between pr-1 font-mono text-[10px] text-muted">
          {DAY_LABELS.map((l, i) => (
            <span key={i} className="h-3.5 leading-3.5">
              {l}
            </span>
          ))}
        </div>
        <div className="flex gap-1">
          {weeks.map((week, wi) => (
            <div key={wi} className="flex flex-col gap-1">
              {week.map((day) => {
                const tip = `${formatDate(day.date, {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                })}: ${day.solved} solved, ${day.reviewed} reviewed, ${day.practiced} practiced`;
                return (
                  <div
                    key={day.date}
                    title={tip}
                    className={`h-3.5 w-3.5 rounded-[3px] transition-opacity hover:opacity-80 ${intensityClass(
                      day.total,
                    )}`}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-2.5 flex items-center justify-end gap-1 font-mono text-[10px] text-muted">
        <span>Less</span>
        {[0, 1, 4, 7, 11].map((n) => (
          <span key={n} className={`h-2.5 w-2.5 rounded-[2px] ${intensityClass(n)}`} />
        ))}
        <span>More</span>
      </div>
    </div>
  );
}
