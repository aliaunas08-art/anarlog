import { format } from "date-fns";
import { type CSSProperties, useLayoutEffect, useMemo, useRef } from "react";

import { cn, parseEventInstant } from "@anlg/utils";

import {
  CALENDAR_DAY_MARKER_CLASS,
  CALENDAR_TODAY_MARKER_CLASS,
} from "./day-cell";
import { EventChip } from "./event-chip";
import { SessionChip } from "./session-chip";

import type { CalendarData } from "~/calendar/hooks";
import { toTz, useNow, useTimezone } from "~/calendar/hooks";
import { useTimeFormat } from "~/shared/hooks/useTimeFormat";
import type { TimelineEventRow } from "~/sidebar/timeline/utils";

export const HOUR_HEIGHT = 48;
const MINUTES_PER_DAY = 24 * 60;
const MIN_BLOCK_MINUTES = 20;
const DEFAULT_DURATION_MINUTES = 30;
const DEFAULT_SCROLL_HOUR = 8;
const GUTTER_WIDTH = 52;

type TimedBlock = {
  eventId: string;
  start: number;
  end: number;
  column: number;
  columns: number;
};

function minutesIntoDay(value: string, tz: string | undefined, dayKey: string) {
  const instant = parseEventInstant(value);
  if (!instant) return null;
  const local = toTz(instant, tz);
  const localKey = format(local, "yyyy-MM-dd");
  // An event that ends after midnight is clamped to the end of its start day.
  if (localKey > dayKey) return MINUTES_PER_DAY;
  if (localKey < dayKey) return 0;
  return local.getHours() * 60 + local.getMinutes();
}

/**
 * Places overlapping events side by side: events that overlap in time share
 * a cluster, and each gets the first free column in it.
 */
export function layoutTimedEvents(
  items: Array<{ eventId: string; start: number; end: number }>,
): TimedBlock[] {
  const sorted = [...items].sort(
    (a, b) =>
      a.start - b.start || b.end - a.end || a.eventId.localeCompare(b.eventId),
  );
  const result: TimedBlock[] = [];
  let cluster: TimedBlock[] = [];
  let clusterEnd = -1;
  let columnEnds: number[] = [];

  const flush = () => {
    const columns = Math.max(1, columnEnds.length);
    for (const block of cluster) block.columns = columns;
    result.push(...cluster);
    cluster = [];
    columnEnds = [];
  };

  for (const item of sorted) {
    if (item.start >= clusterEnd && cluster.length > 0) flush();
    let column = columnEnds.findIndex((end) => end <= item.start);
    if (column === -1) {
      column = columnEnds.length;
      columnEnds.push(item.end);
    } else {
      columnEnds[column] = item.end;
    }
    cluster.push({ ...item, column, columns: 1 });
    clusterEnd = Math.max(clusterEnd, item.end);
  }
  if (cluster.length > 0) flush();
  return result;
}

function useDayEvents(day: Date, calendarData: CalendarData) {
  const tz = useTimezone();
  const dayKey = format(day, "yyyy-MM-dd");
  const eventIds = calendarData.eventIdsByDate[dayKey];

  return useMemo(() => {
    const allDay: string[] = [];
    const timed: Array<{ eventId: string; start: number; end: number }> = [];

    for (const eventId of eventIds ?? []) {
      const event = calendarData.eventsById[eventId] as
        | TimelineEventRow
        | undefined;
      if (!event) continue;
      if (event.is_all_day || !event.started_at) {
        allDay.push(eventId);
        continue;
      }
      const start = minutesIntoDay(event.started_at, tz, dayKey);
      if (start === null) continue;
      const rawEnd = event.ended_at
        ? minutesIntoDay(event.ended_at, tz, dayKey)
        : null;
      const end = Math.min(
        MINUTES_PER_DAY,
        Math.max(
          start + MIN_BLOCK_MINUTES,
          rawEnd ?? start + DEFAULT_DURATION_MINUTES,
        ),
      );
      timed.push({ eventId, start, end });
    }

    return { allDay, blocks: layoutTimedEvents(timed) };
  }, [calendarData.eventsById, dayKey, eventIds, tz]);
}

export function TimeGridView({
  days,
  calendarData,
}: {
  days: Date[];
  calendarData: CalendarData;
}) {
  const now = useNow();
  const timeFormat = useTimeFormat();
  const scrollRef = useRef<HTMLDivElement>(null);
  const todayKey = format(now, "yyyy-MM-dd");
  const showsToday = days.some((d) => format(d, "yyyy-MM-dd") === todayKey);
  const rangeKey = days.length
    ? `${format(days[0], "yyyy-MM-dd")}:${days.length}`
    : "";

  // Open on the current time when today is visible, else the working day.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const hour = showsToday
      ? Math.max(0, now.getHours() - 1)
      : DEFAULT_SCROLL_HOUR;
    el.scrollTop = hour * HOUR_HEIGHT;
    // Only when the visible range changes, not on every clock tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeKey]);

  const columns = `${GUTTER_WIDTH}px repeat(${days.length}, minmax(0, 1fr))`;
  const hours = useMemo(() => Array.from({ length: 24 }, (_, i) => i), []);
  const hourLabel = (hour: number) => {
    const d = new Date(2000, 0, 1, hour);
    return format(d, timeFormat.includes("H") ? "HH:mm" : "h a");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className="border-border grid border-b"
        style={{ gridTemplateColumns: columns }}
      >
        <div />
        {days.map((day) => {
          const isToday = format(day, "yyyy-MM-dd") === todayKey;
          const weekend = day.getDay() === 0 || day.getDay() === 6;
          return (
            <div
              key={`h-${day.toISOString()}`}
              className="flex items-center justify-center gap-1.5 py-2 text-xs font-medium"
            >
              <span
                className={
                  weekend ? "text-muted-foreground" : "text-foreground"
                }
              >
                {format(day, "EEE")}
              </span>
              <span
                className={cn([
                  CALENDAR_DAY_MARKER_CLASS,
                  "size-6 text-xs",
                  isToday && CALENDAR_TODAY_MARKER_CLASS,
                ])}
              >
                {format(day, "d")}
              </span>
            </div>
          );
        })}
      </div>

      <AllDayRow days={days} calendarData={calendarData} columns={columns} />

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        <div
          className="relative grid"
          style={{
            gridTemplateColumns: columns,
            height: 24 * HOUR_HEIGHT,
          }}
        >
          <div className="relative">
            {hours.map((hour) =>
              hour === 0 ? null : (
                <span
                  key={hour}
                  className="text-muted-foreground absolute right-2 -translate-y-1/2 text-[10px] whitespace-nowrap"
                  style={{ top: hour * HOUR_HEIGHT }}
                >
                  {hourLabel(hour)}
                </span>
              ),
            )}
          </div>
          {days.map((day) => (
            <DayColumn
              key={day.toISOString()}
              day={day}
              calendarData={calendarData}
              isToday={format(day, "yyyy-MM-dd") === todayKey}
              nowMinutes={now.getHours() * 60 + now.getMinutes()}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function AllDayRow({
  days,
  calendarData,
  columns,
}: {
  days: Date[];
  calendarData: CalendarData;
  columns: string;
}) {
  return (
    <div
      className="border-border grid max-h-28 overflow-y-auto border-b"
      style={{ gridTemplateColumns: columns }}
    >
      <div className="text-muted-foreground flex items-start justify-end pt-1.5 pr-2 text-[10px]">
        all-day
      </div>
      {days.map((day) => (
        <AllDayCell
          key={`a-${day.toISOString()}`}
          day={day}
          calendarData={calendarData}
        />
      ))}
    </div>
  );
}

function AllDayCell({
  day,
  calendarData,
}: {
  day: Date;
  calendarData: CalendarData;
}) {
  const { allDay } = useDayEvents(day, calendarData);
  const sessionIds =
    calendarData.sessionIdsByDate[format(day, "yyyy-MM-dd")] ?? [];
  return (
    <div className="border-l-border flex min-h-7 min-w-0 flex-col gap-0.5 border-l p-0.5">
      {allDay.map((eventId) => (
        <EventChip
          key={eventId}
          eventId={eventId}
          event={calendarData.eventsById[eventId]}
        />
      ))}
      {sessionIds.map((sessionId) => (
        <SessionChip
          key={sessionId}
          sessionId={sessionId}
          session={calendarData.sessionsById[sessionId]}
        />
      ))}
    </div>
  );
}

function DayColumn({
  day,
  calendarData,
  isToday,
  nowMinutes,
}: {
  day: Date;
  calendarData: CalendarData;
  isToday: boolean;
  nowMinutes: number;
}) {
  const { blocks } = useDayEvents(day, calendarData);
  const weekend = day.getDay() === 0 || day.getDay() === 6;

  return (
    <div
      className={cn([
        "border-l-border relative border-l",
        weekend && "bg-muted/60",
      ])}
      style={{
        backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR_HEIGHT - 1}px, var(--border) ${HOUR_HEIGHT - 1}px, var(--border) ${HOUR_HEIGHT}px)`,
      }}
    >
      {blocks.map((block) => {
        const style: CSSProperties = {
          top: (block.start / 60) * HOUR_HEIGHT + 1,
          height: Math.max(
            18,
            ((block.end - block.start) / 60) * HOUR_HEIGHT - 2,
          ),
          left: `calc(${(block.column / block.columns) * 100}% + 2px)`,
          width: `calc(${100 / block.columns}% - 4px)`,
        };
        return (
          <EventChip
            key={block.eventId}
            eventId={block.eventId}
            event={calendarData.eventsById[block.eventId]}
            layout="block"
            blockStyle={style}
          />
        );
      })}
      {isToday && (
        <div
          className="pointer-events-none absolute right-0 left-0 z-10"
          style={{ top: (nowMinutes / 60) * HOUR_HEIGHT }}
          aria-hidden="true"
        >
          <div className="absolute -top-[3px] -left-[4px] size-[7px] rounded-full bg-red-500" />
          <div className="h-px bg-red-500" />
        </div>
      )}
    </div>
  );
}
