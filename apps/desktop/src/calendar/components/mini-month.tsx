import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { useMemo, useState } from "react";

import { CaretDown, CaretUp } from "@anlg/ui/components/icons";
import { cn } from "@anlg/utils";

import { useNow, useWeekStartsOn } from "~/calendar/hooks";
import { useCalendarNavigation } from "~/calendar/navigation";

const WEEKDAY_LETTERS_SUN = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const WEEKDAY_LETTERS_MON = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

/**
 * A compact month at the top of the calendar sidebar. The days the main view
 * shows are highlighted, and clicking a day jumps the main view there.
 */
export function MiniMonth() {
  const now = useNow();
  const weekStartsOn = useWeekStartsOn();
  const visibleRange = useCalendarNavigation((s) => s.visibleRange);
  const requestFocus = useCalendarNavigation((s) => s.requestFocus);
  const [shownMonth, setShownMonth] = useState(() => startOfMonth(now));

  // Follow the main view when it moves to another month.
  const [followedStart, setFollowedStart] = useState<number | null>(null);
  const visibleStartMs = visibleRange?.start.getTime() ?? null;
  if (visibleRange && visibleStartMs !== followedStart) {
    setFollowedStart(visibleStartMs);
    const mid = new Date(
      (visibleRange.start.getTime() + visibleRange.end.getTime()) / 2,
    );
    if (!isSameMonth(mid, shownMonth)) setShownMonth(startOfMonth(mid));
  }

  const weeks = useMemo(() => {
    const start = startOfWeek(startOfMonth(shownMonth), { weekStartsOn });
    const end = endOfWeek(endOfMonth(shownMonth), { weekStartsOn });
    const days = eachDayOfInterval({ start, end });
    // Always six rows so the sidebar doesn't jump between months.
    while (days.length < 42) {
      const last = days[days.length - 1];
      days.push(
        new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1),
      );
    }
    const rows: Date[][] = [];
    for (let i = 0; i < days.length; i += 7) rows.push(days.slice(i, i + 7));
    return rows;
  }, [shownMonth, weekStartsOn]);

  const cells = weeks.flat();
  const todayKey = format(now, "yyyy-MM-dd");
  const inRange = (day: Date) =>
    !!visibleRange &&
    startOfDay(day) >= visibleRange.start &&
    startOfDay(day) < visibleRange.end;
  const letters =
    weekStartsOn === 1 ? WEEKDAY_LETTERS_MON : WEEKDAY_LETTERS_SUN;

  return (
    <div className="flex flex-col gap-1 pt-1 pb-3 select-none">
      <div className="flex items-center justify-between px-1">
        <span className="text-sm font-semibold">
          {format(shownMonth, "MMMM yyyy")}
        </span>
        <div className="flex items-center">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => setShownMonth((m) => addMonths(m, -1))}
            className="text-muted-foreground hover:bg-accent hover:text-foreground rounded-full p-1"
          >
            <CaretUp className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label="Next month"
            onClick={() => setShownMonth((m) => addMonths(m, 1))}
            className="text-muted-foreground hover:bg-accent hover:text-foreground rounded-full p-1"
          >
            <CaretDown className="size-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 text-center">
        {letters.map((letter) => (
          <span
            key={letter}
            className="text-muted-foreground py-1 text-[11px] font-medium"
          >
            {letter}
          </span>
        ))}
        {cells.map((day, index) => {
          const key = format(day, "yyyy-MM-dd");
          const isToday = key === todayKey;
          const highlighted = inRange(day);
          const col = index % 7;
          const prevHighlighted = col > 0 && inRange(cells[index - 1]);
          const nextHighlighted = col < 6 && inRange(cells[index + 1]);
          return (
            <div
              key={key}
              className={cn([
                "flex h-7 items-center justify-center",
                highlighted && "bg-accent",
                highlighted && !prevHighlighted && "rounded-l-lg",
                highlighted && !nextHighlighted && "rounded-r-lg",
              ])}
            >
              <button
                type="button"
                onClick={() => requestFocus(startOfDay(day))}
                aria-label={format(day, "EEEE, MMMM d")}
                aria-current={isToday ? "date" : undefined}
                className={cn([
                  "flex size-6 items-center justify-center rounded-md text-xs tabular-nums",
                  isToday
                    ? "bg-red-500 font-semibold text-white"
                    : "hover:bg-foreground/10",
                  !isToday &&
                    !isSameMonth(day, shownMonth) &&
                    "text-muted-foreground/60",
                ])}
              >
                {format(day, "d")}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
