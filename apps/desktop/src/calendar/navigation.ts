import { create } from "zustand";

/**
 * Shared between the calendar page and its sidebar mini month: the page
 * publishes the range it shows, and the mini month asks it to jump to a date.
 */
type CalendarNavigationState = {
  visibleRange: { start: Date; end: Date } | null;
  focusRequest: { date: Date; seq: number } | null;
  setVisibleRange: (start: Date, end: Date) => void;
  requestFocus: (date: Date) => void;
};

export const useCalendarNavigation = create<CalendarNavigationState>((set) => ({
  visibleRange: null,
  focusRequest: null,
  setVisibleRange: (start, end) =>
    set((state) =>
      state.visibleRange &&
      state.visibleRange.start.getTime() === start.getTime() &&
      state.visibleRange.end.getTime() === end.getTime()
        ? state
        : { visibleRange: { start, end } },
    ),
  requestFocus: (date) =>
    set((state) => ({
      focusRequest: { date, seq: (state.focusRequest?.seq ?? 0) + 1 },
    })),
}));
