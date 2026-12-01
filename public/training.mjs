const DAY = 86_400_000;
const START = Date.UTC(2026, 10, 30);
const FIRST_SESSION = Date.UTC(2026, 11, 1);
export const RACE = Date.UTC(2027, 2, 6);
export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const DEFAULT_DAYS = [1, 3];
export const STORAGE_KEY = "la-5k-planner-v1";
export const modes = ["plan", "short", "walk", "rest"];
const dayIndices = DAYS.map((_, day) => day);
const pacific = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "numeric", day: "numeric" });
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export const WEEKS = [
  { phase: "Find your rhythm", miles: [1.4, 1.6, 2.2], note: "Start with relaxed intervals. Finish each run feeling like you could do a little more." },
  { phase: "Build consistency", miles: [1.5, 1.7, 2.4], note: "Keep the same rhythm as last week and add a little distance." },
  { phase: "Build consistency", miles: [1.6, 1.8, 2.6], note: "Keep your walk breaks from the start, even while you feel fresh." },
  { phase: "Recovery week", miles: [1.4, 1.5, 2.2], note: "Take the shorter distances as a chance to recover. Keep climbing relaxed too." },
  { phase: "Build endurance", miles: [1.6, 1.8, 2.6], note: "Try a longer jog interval on the rhythm day if you can still talk in sentences." },
  { phase: "Build endurance", miles: [1.7, 1.9, 2.8], note: "Keep the long run easy enough to finish with the same intervals you started with." },
  { phase: "Build endurance", miles: [1.8, 2.0, 3.0], note: "Revisit three miles at an easy effort. Choose a familiar route or treadmill setup." },
  { phase: "Recovery week", miles: [1.5, 1.7, 2.4], note: "Back off the distance and keep all three runs conversational." },
  { phase: "Race practice", miles: [1.8, 2.0, 3.0], note: "Use the long run to practice the run-walk rhythm you want on race day." },
  { phase: "5K rehearsal", miles: [1.8, 2.1, 3.1], note: "Cover the full 5K at an easy effort. Try the shoes and walk breaks you plan to use on race day." },
  { phase: "Race practice", miles: [1.9, 2.1, 3.1], note: "Repeat the distance only if you recovered well. The shorter option works here, too." },
  { phase: "Recovery week", miles: [1.6, 1.8, 2.6], note: "Give your legs a lighter week after the 5K practice." },
  { phase: "Taper", miles: [1.5, 1.6, 2.4], note: "Keep the familiar rhythm and reduce the distance so you head into race week fresh." },
  { phase: "Race week", miles: [1.2, 0, 3.1], note: "One short run, light climbing early in the week, and Friday off. Start the 5K with your practiced walk breaks." },
];

export const LAST_WEEK = WEEKS.length - 1;

export function pacificDay(now = new Date()) {
  const parts = Object.fromEntries(pacific.formatToParts(now).map(part => [part.type, part.value]));
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
}

export function currentWeek(today) {
  return Math.max(0, Math.min(LAST_WEEK, Math.floor((today - START) / (7 * DAY))));
}

export function daysToRace(today) {
  return (RACE - today) / DAY;
}

export function sessionDate(week, day) {
  return START + (7 * week + day) * DAY;
}

export function dateLabel(date) {
  return shortDate.format(date);
}

export function weekRange(week) {
  const start = sessionDate(week, week === 0 ? 1 : 0);
  const end = sessionDate(week, week === LAST_WEEK ? 5 : 6);
  return `${dateLabel(start)} – ${dateLabel(end)}`;
}

export function isWorkoutKey(key) {
  return /^(?:[0-9]|1[0-3]):(?:easy|rhythm|long|race|climb-0|climb-1)$/.test(key);
}

export function cleanState(value) {
  const days = Array.isArray(value?.days) ? [...new Set(value.days)].filter(day => dayIndices.includes(day)) : [];
  const completed = {};
  const adjustments = {};
  for (const [key, mode] of Object.entries(value?.completed ?? {})) {
    if (isWorkoutKey(key) && modes.includes(mode) && mode !== "rest") completed[key] = mode;
  }
  for (const [key, mode] of Object.entries(value?.adjustments ?? {})) {
    if (isWorkoutKey(key) && modes.includes(mode) && !key.endsWith(":race")) adjustments[key] = mode;
  }
  return {
    days: days.length === 2 ? days.sort((a, b) => a - b) : [...DEFAULT_DAYS],
    terrain: value?.terrain === "treadmill" ? "treadmill" : "outdoor",
    easier: Array.isArray(value?.easier) ? [...new Set(value.easier)].filter(week => Number.isInteger(week) && week >= 0 && week <= LAST_WEEK) : [],
    completed,
    adjustments,
  };
}

function combinations(days) {
  const choices = [];
  for (let a = 0; a < days.length - 2; a += 1) {
    for (let b = a + 1; b < days.length - 1; b += 1) {
      for (let c = b + 1; c < days.length; c += 1) choices.push([days[a], days[b], days[c]]);
    }
  }
  return choices;
}

function runDays(openDays, week, climbs) {
  if (week === LAST_WEEK) {
    const candidates = [1, 0, 2, 3];
    return [candidates.find(day => openDays.includes(day)), null, 5];
  }
  const score = ([easy, rhythm, long]) => {
    const gaps = [rhythm - easy, long - rhythm];
    if (week !== 0) gaps.push(easy + 7 - long);
    const backToBack = gaps.filter(gap => gap === 1).length;
    const uneven = gaps.reduce((sum, gap) => sum + Math.abs(gap - 2), 0);
    const prior = (long + 6) % 7;
    return 25 * backToBack + 3 * uneven + (climbs.includes(prior) ? 5 : 0) + Math.max(0, 5 - long) * 3;
  };
  return combinations(openDays).sort((a, b) => score(a) - score(b))[0];
}

export function schedule(week, preferences) {
  const allowed = dayIndices.filter(day => {
    const date = sessionDate(week, day);
    return date >= FIRST_SESSION && date <= RACE;
  });
  const canClimb = allowed.filter(day => week !== LAST_WEEK || day <= 3);
  const preferredClimbs = preferences.filter(day => canClimb.includes(day));
  const climbs = week === 0 && preferredClimbs.length < 2
    ? [...preferredClimbs, ...canClimb.filter(day => !preferredClimbs.includes(day))].slice(0, 2).sort((a, b) => a - b)
    : preferredClimbs;
  const openDays = allowed.filter(day => !climbs.includes(day));
  const runs = runDays(openDays, week, climbs);
  const type = ["easy", "rhythm", week === LAST_WEEK ? "race" : "long"];
  return allowed.map(day => {
    const climbIndex = climbs.indexOf(day);
    const runIndex = runs.indexOf(day);
    const date = sessionDate(week, day);
    if (climbIndex !== -1) return { day, date, week, type: "climb", key: `${week}:climb-${climbIndex}` };
    if (runIndex !== -1) {
      return { day, date, week, type: type[runIndex], key: `${week}:${type[runIndex]}`, miles: WEEKS[week].miles[runIndex] };
    }
    return { day, date, week, type: "recovery", key: `${week}:recovery-${day}` };
  });
}

export function workoutMode(workout, state) {
  if (["race", "recovery"].includes(workout.type)) return "plan";
  return state.completed[workout.key] ?? state.adjustments[workout.key] ?? (state.easier.includes(workout.week) ? "short" : "plan");
}

export function runMiles(workout, state, mode = workoutMode(workout, state)) {
  if (mode === "rest" || mode === "walk" || !workout.miles) return 0;
  return mode === "short" ? Math.round(workout.miles * 7) / 10 : workout.miles;
}

export function weekMileage(workouts, state) {
  const distances = workouts.map(workout => runMiles(workout, state));
  return {
    total: Math.round(distances.reduce((sum, distance) => sum + distance, 0) * 10) / 10,
    longest: Math.max(0, ...distances),
  };
}

export function intervals(workout, mode) {
  if (mode === "short") return "30 sec jog / 1 min walk";
  if (workout.type === "easy" || workout.week < 4 || [7, 11].includes(workout.week)) return "1 min jog / 1 min walk";
  if (["race", "long"].includes(workout.type)) return "Your practiced run-walk ratio";
  return "2 min jog / 1 min walk, if comfortable";
}

export function formatMiles(miles) {
  return miles.toFixed(1);
}
