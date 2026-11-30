import { Session } from '../../site/site-data';

/** A session placed in the week grid: `lane` of `lanes` side by side when sessions of the same day overlap. */
export interface WeekBlock {
  session: Session;
  lane: number;
  lanes: number;
}

export interface WeekLayout {
  /** First and last minute shown, on whole hours around the sessions. */
  from: number;
  to: number;
  /** Monday (1) to Sunday (7). */
  days: { day: number; blocks: WeekBlock[] }[];
}

/**
 * Places the sessions of the week: each day's overlapping sessions form a group whose members share the column
 * width, a session taking the first lane free at its start.
 */
export function weekLayout(all: Session[]): WeekLayout {
  const from = all.length ? Math.floor(Math.min(...all.map((s) => s.start)) / 60) * 60 : 8 * 60;
  const to = all.length ? Math.ceil(Math.max(...all.map((s) => s.end)) / 60) * 60 : 20 * 60;
  const days = [1, 2, 3, 4, 5, 6, 7].map((day) => {
    const list = all.filter((s) => s.day === day).sort((a, b) => a.start - b.start || a.end - b.end);
    const blocks: WeekBlock[] = [];
    let group: WeekBlock[] = [];
    let laneEnds: number[] = [];
    let groupEnd = -1;
    const close = () => {
      for (const b of group) b.lanes = laneEnds.length;
      group = [];
      laneEnds = [];
    };
    for (const session of list) {
      if (session.start >= groupEnd) close();
      let lane = laneEnds.findIndex((end) => end <= session.start);
      if (lane < 0) lane = laneEnds.push(session.end) - 1;
      else laneEnds[lane] = session.end;
      const block = { session, lane, lanes: 1 };
      group.push(block);
      blocks.push(block);
      groupEnd = Math.max(groupEnd, session.end);
    }
    close();
    return { day, blocks };
  });
  return { from, to, days };
}

/** Dates of the current week, Monday first. */
export function weekDates(today = new Date()): Date[] {
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  return [0, 1, 2, 3, 4, 5, 6].map((i) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i));
}
