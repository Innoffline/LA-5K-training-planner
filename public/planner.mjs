import {
  DAYS, LAST_WEEK, STORAGE_KEY, WEEKS, cleanState, currentWeek, dateLabel, daysToRace,
  formatMiles, intervals, pacificDay, runMiles, schedule, weekMileage, weekRange, workoutMode,
} from "./training.mjs";

const byId = id => document.getElementById(id);
const icons = {
  lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  sliders: '<path d="M4 7h4m4 0h8M4 17h8m4 0h4"/><circle cx="10" cy="7" r="2"/><circle cx="14" cy="17" r="2"/>',
  left: '<path d="m14 6-6 6 6 6"/>',
  right: '<path d="m10 6 6 6-6 6"/>',
  feather: '<path d="M20 4c-7-1-13 3-13 9v4h4c6 0 10-6 9-13ZM4 20l11-11m-4 8v-4"/>',
  chart: '<path d="M4 4v16h16M8 15v-3m5 3V8m5 7V5"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19m0-14-1.4 1.4M6.4 17.6 5 19"/>',
  treadmill: '<path d="M3 16h14l3-10h2M5 20h14a2 2 0 0 0 0-4H5a2 2 0 0 0 0 4Zm1-2h.01m12 0h.01"/>',
  heart: '<path d="M20.8 9a5 5 0 0 0-8.8-3.2A5 5 0 0 0 3.2 9c0 4 4.7 7.4 8.8 10 4.1-2.6 8.8-6 8.8-10Z"/>',
  flag: '<path d="M5 21V4m0 1h14l-3 4 3 4H5"/>',
  climb: '<path d="m2 20 7-13 3 5 3-7 7 15H2Zm4-7 3 1 2-2m3 0 2 2 2-1"/>',
  run: '<circle cx="15.8" cy="4.5" r="2"/><path d="m4 20 5-2 3-5m-5-2 2-4 4 1 3 4h4m-7-4-2 5 4 2v5"/>',
  walk: '<circle cx="14.5" cy="4.5" r="2"/><path d="m5 14 4-2 3-4 2 5 4 1m-6-6-1 8-4 5m4-5 5 5"/>',
  rest: '<path d="M20 15.1A8.4 8.4 0 0 1 8.9 4 8.4 8.4 0 1 0 20 15.1Z"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
};
function icon(name) {
  return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
}

document.querySelectorAll("[data-icon]").forEach(element => {
  element.innerHTML = icon(element.dataset.icon);
});

const today = pacificDay();
const thisWeek = currentWeek(today);
let selectedWeek = thisWeek;
let state = cleanState(null);
let ready = false;
let busy = false;
let retryChange;
let legacyPlan;
try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) legacyPlan = cleanState(JSON.parse(saved));
} catch {
  // The signed-in plan remains available when browser storage is blocked.
}

const workouts = byId("workouts");
const climbDialog = byId("climb-dialog");
const workoutDialog = byId("workout-dialog");
let activeWorkout;

const titles = {
  climb: "Climbing",
  easy: "Easy run-walk",
  rhythm: "Rhythm run-walk",
  long: "Long run-walk",
  race: "LA 5K race",
  recovery: "Recovery day",
};
const terrainCopy = {
  outdoor: {
    title: "Take it outside",
    text: "Start on a flat, familiar route. Use a timer for walk breaks. Later in the plan, try gentle rolling hills and walk the steeper stretches.",
  },
  treadmill: {
    title: "Set an easy pace indoors",
    text: "Start at 0% incline. Set a comfortable walk speed and a relaxed jog speed. Use the same intervals and distance you’d use outside.",
  },
};

function syncStatus(message, canRetry = false) {
  byId("storage-note").textContent = message;
  byId("retry-sync").hidden = !canRetry;
}

function syncControls() {
  const disabled = !ready || busy || Boolean(retryChange);
  for (const control of document.querySelectorAll("#climb-settings, #easier-week, #import-progress, [data-terrain], [data-complete]")) {
    control.disabled = disabled;
  }
}

function updatePlan(result) {
  state = cleanState(result.state);
  byId("import-banner").hidden = result.saved || !legacyPlan;
}

async function loadPlan() {
  busy = true;
  syncControls();
  syncStatus("Loading your account plan…");
  try {
    const response = await fetch("/api/planner", { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error("Could not load plan.");
    updatePlan(await response.json());
    ready = true;
    syncStatus("Progress syncs to your account.");
  } catch {
    syncStatus("Couldn’t load your account plan.", true);
  }
  busy = false;
  render();
}

async function save(message, change, restoreFocus) {
  if (!ready || busy) return;
  busy = true;
  syncControls();
  syncStatus("Saving to your account…");
  let saved = false;
  try {
    const response = await fetch("/api/planner", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(change),
      signal: AbortSignal.timeout(10_000),
    });
    const result = await response.json();
    if (change.kind === "import" && response.status === 409 && result.saved) {
      updatePlan(result);
      retryChange = undefined;
      syncStatus("Loaded the plan already saved to your account.");
    } else {
      if (!response.ok) throw new Error("Could not save plan.");
      updatePlan(result);
      retryChange = undefined;
      syncStatus("Saved to your account.");
      byId("status").textContent = message;
      saved = true;
    }
  } catch {
    retryChange = { message, change, restoreFocus };
    syncStatus("Couldn’t confirm the save. Retry to sync.", true);
  }
  busy = false;
  render();
  if (saved && restoreFocus) document.querySelector(restoreFocus)?.focus({ preventScroll: true });
}

function countdown() {
  const left = daysToRace(today);
  byId("countdown").textContent = left > 0 ? String(left) : left === 0 ? "Today" : "Mar 6";
  byId("countdown-label").textContent = left > 0 ? (left === 1 ? "DAY TO GO" : "DAYS TO GO") : left === 0 ? "RACE DAY" : "RACE DATE";
}

function workoutInfo(workout, mode = workoutMode(workout, state)) {
  if (workout.type === "recovery" || mode === "rest") {
    return { title: mode === "rest" ? "Rest day" : titles.recovery, detail: "Rest or take an easy walk", icon: "rest", category: "recovery" };
  }
  if (mode === "walk") {
    return { title: "Easy walk", detail: "15–25 min · Comfortable effort", icon: "walk", category: "run" };
  }
  if (workout.type === "climb") {
    const short = mode === "short" || workout.week === LAST_WEEK;
    return { title: short ? "Light climbing" : titles.climb, detail: short ? "30–45 min · Easy technique" : "60–90 min · Comfortable effort", icon: "climb", category: "climb" };
  }
  if (workout.type === "race") {
    return { title: titles.race, detail: "3.1 mi · 8:00 a.m. PT", icon: "flag", category: "race" };
  }
  const miles = runMiles(workout, state, mode);
  return {
    title: titles[workout.type],
    detail: `${formatMiles(miles)} mi · ${intervals(workout, mode)}`,
    icon: "run",
    category: "run",
  };
}

function workoutRow(workout) {
  const mode = workoutMode(workout, state);
  const info = workoutInfo(workout, mode);
  const completed = Object.hasOwn(state.completed, workout.key);
  const trackable = workout.type !== "recovery" && mode !== "rest";
  const adjustment = workout.type === "recovery" || workout.type === "race" || mode === "plan"
    ? "" : '<span class="adjusted">Adjusted</span>';
  return `<li class="workout-row ${info.category} ${completed ? "completed" : ""}">
    <div class="workout-day"><strong>${DAYS[workout.day].slice(0, 3)}</strong><span>${dateLabel(workout.date)}</span></div>
    <span class="workout-icon">${icon(info.icon)}</span>
    <button type="button" class="workout-open" data-workout="${workout.key}" aria-haspopup="dialog">
      <span class="workout-name">${info.title} ${adjustment}</span><span class="workout-detail">${info.detail}</span>
    </button>
    ${trackable ? `<label class="check-wrap"><input type="checkbox" data-complete="${workout.key}" aria-label="Complete ${info.title} on ${DAYS[workout.day]}" ${completed ? "checked" : ""}></label>` : '<span class="rest-mark" aria-hidden="true">–</span>'}
  </li>`;
}

function renderSchedule() {
  const week = WEEKS[selectedWeek];
  const entries = schedule(selectedWeek, state.days);
  const active = entries.filter(workout => workout.type !== "recovery" && workoutMode(workout, state) !== "rest");
  const done = active.filter(workout => Object.hasOwn(state.completed, workout.key)).length;
  const easier = state.easier.includes(selectedWeek);
  byId("week-summary").textContent = selectedWeek === thisWeek ? "Your schedule for this week" : "Your schedule through race day";
  byId("week-title").textContent = `Week ${selectedWeek + 1}`;
  byId("week-range").textContent = weekRange(selectedWeek);
  byId("week-note").textContent = easier
    ? "Shorter sessions are on for this week. Use workout details to make any session a walk or rest day."
    : week.note;
  byId("completion-count").textContent = `${done} / ${active.length} complete`;
  byId("completion-bar").max = Math.max(1, active.length);
  byId("completion-bar").value = done;
  byId("previous-week").disabled = selectedWeek === 0;
  byId("next-week").disabled = selectedWeek === LAST_WEEK;
  byId("current-week").hidden = selectedWeek === thisWeek;
  byId("easier-week").setAttribute("aria-pressed", String(easier));
  workouts.innerHTML = entries.map(workoutRow).join("");
}

function renderChart() {
  const totals = WEEKS.map((_, week) => weekMileage(schedule(week, state.days), state));
  const active = totals[selectedWeek];
  byId("total-mileage").textContent = formatMiles(active.total);
  byId("longest").textContent = active.longest ? `Longest ${formatMiles(active.longest)} mi` : "No run-walk miles";
  byId("chart-week").textContent = WEEKS[selectedWeek].phase;
  byId("weekly-chart").innerHTML = totals.map(({ total }, week) => {
    const label = `Week ${week + 1}, ${weekRange(week)}, ${formatMiles(total)} planned miles`;
    return `<button type="button" class="chart-week ${week === LAST_WEEK ? "race-week" : ""}" data-week="${week}" aria-label="${label}" title="${label}" aria-pressed="${week === selectedWeek}">
      <span class="bar" style="--bar-height:${100 * total / 8}%"></span>
      <span class="bar-label" aria-hidden="true">${week + 1}</span>
    </button>`;
  }).join("");
}

function renderTerrain() {
  document.querySelectorAll("[data-terrain]").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.terrain === state.terrain));
  });
  const copy = terrainCopy[state.terrain];
  byId("terrain-guide").innerHTML = `<h3>${copy.title}</h3><p>${copy.text}</p>`;
}

function render() {
  renderSchedule();
  renderChart();
  renderTerrain();
  syncControls();
}

function selectWeek(week) {
  selectedWeek = week;
  render();
  byId("status").textContent = `Week ${week + 1}, ${weekRange(week)}.`;
}

function updateClimbSelection() {
  const checks = [...byId("climb-days").querySelectorAll("input")];
  const count = checks.filter(box => box.checked).length;
  checks.forEach(box => { box.disabled = count === 2 && !box.checked; });
  byId("climb-count").textContent = `${count} of 2 selected`;
  byId("save-climb").disabled = count !== 2;
}

function workoutDescription(workout, mode) {
  if (mode === "rest" || workout.type === "recovery") {
    return "Give yourself a full rest day or take a relaxed walk if that helps you feel looser.";
  }
  if (mode === "walk") {
    return "Take a comfortable 15 to 25 minute walk on a flat route or on a treadmill. Finish feeling like you could keep going.";
  }
  if (workout.type === "climb") {
    return mode === "short" || workout.week === LAST_WEEK
      ? "Climb easy routes and take generous breaks. Finish before your legs or grip feel tired."
      : "Use your usual 60 to 90 minute window and take breaks between routes. Keep the session easier when it falls close to your long run.";
  }
  if (workout.type === "race") {
    return "Start at a pace you can sustain and take your first walk break as planned. Use the run-walk rhythm you practiced and walk uphill as needed.";
  }
  return state.terrain === "treadmill"
    ? "Start at 0% incline with an easy walk. Use a relaxed jog speed and lower it for each walk break. Finish with an easy walk."
    : "Start with an easy walk on a flat route and set a timer for your intervals. Walk the steeper sections and cool down with an easy walk.";
}

function renderWorkoutDetails(workout, mode) {
  const info = workoutInfo(workout, mode);
  byId("workout-details").innerHTML = `<p class="detail-dose">${info.detail}</p><p>${workoutDescription(workout, mode)}</p>`;
}

function openWorkout(workout) {
  activeWorkout = workout;
  const mode = workoutMode(workout, state);
  const adjustable = ready && !busy && !retryChange
    && !["race", "recovery"].includes(workout.type) && !Object.hasOwn(state.completed, workout.key);
  byId("workout-date").textContent = `${DAYS[workout.day]}, ${dateLabel(workout.date)}`;
  byId("workout-title").textContent = titles[workout.type];
  byId("adjust-fieldset").hidden = !adjustable;
  byId("save-workout").hidden = !adjustable;
  const custom = state.adjustments[workout.key] ?? "default";
  const fallback = state.easier.includes(workout.week) ? "short" : "plan";
  const labels = {
    default: fallback === "short" ? "Use easier week setting" : "Follow the weekly plan",
    plan: "Do the full planned session",
    short: workout.type === "climb" ? "Climb easy for 30–45 min" : "Shorten the run and take more walk breaks",
    walk: "Swap for an easy walk",
    rest: "Take a rest day",
  };
  const options = ["default", fallback === "short" ? "plan" : "short", "walk", "rest"];
  if (!options.includes(custom)) options.splice(2, 0, custom);
  byId("workout-options").innerHTML = options.map(option => `<label class="radio-option">
    <input type="radio" name="adjustment" value="${option}" ${option === custom ? "checked" : ""}><span>${labels[option]}</span></label>`).join("");
  renderWorkoutDetails(workout, mode);
  workoutDialog.showModal();
}

byId("previous-week").addEventListener("click", () => {
  selectWeek(selectedWeek - 1);
  if (selectedWeek === 0) byId("next-week").focus();
});
byId("next-week").addEventListener("click", () => {
  selectWeek(selectedWeek + 1);
  if (selectedWeek === LAST_WEEK) byId("previous-week").focus();
});
byId("current-week").addEventListener("click", () => {
  selectWeek(thisWeek);
  byId("easier-week").focus();
});
byId("easier-week").addEventListener("click", () => {
  const on = state.easier.includes(selectedWeek);
  save(on ? "Weekly plan restored." : "Easier week enabled.", { kind: "easier", key: selectedWeek, value: !on });
});

byId("weekly-chart").addEventListener("click", event => {
  const button = event.target.closest("[data-week]");
  if (!button) return;
  selectWeek(Number(button.dataset.week));
  byId("weekly-chart").querySelector(`[data-week="${selectedWeek}"]`).focus({ preventScroll: true });
});

byId("climb-settings").addEventListener("click", () => {
  byId("climb-days").innerHTML = DAYS.map((day, index) => `<label class="day-option">
    <input type="checkbox" name="climb" value="${index}" aria-label="${day}" ${state.days.includes(index) ? "checked" : ""}><span>${day.slice(0, 3)}</span>
  </label>`).join("");
  updateClimbSelection();
  climbDialog.showModal();
});
byId("climb-days").addEventListener("change", updateClimbSelection);
byId("climb-form").addEventListener("submit", event => {
  event.preventDefault();
  const days = new FormData(event.currentTarget).getAll("climb").map(Number);
  if (days.length !== 2) return;
  climbDialog.close();
  save(`Climbing days saved for ${days.map(day => DAYS[day]).join(" and ")}.`, { kind: "days", value: days }, "#climb-settings");
});

workouts.addEventListener("click", event => {
  const button = event.target.closest("[data-workout]");
  if (!button) return;
  const workout = schedule(selectedWeek, state.days).find(entry => entry.key === button.dataset.workout);
  openWorkout(workout);
});
workouts.addEventListener("change", event => {
  const key = event.target.dataset.complete;
  if (!key) return;
  const workout = schedule(selectedWeek, state.days).find(entry => entry.key === key);
  const value = event.target.checked ? workoutMode(workout, state) : null;
  save(value ? "Workout marked complete." : "Workout marked incomplete.",
    { kind: "completed", key, value }, `[data-complete="${key}"]`);
});

byId("workout-options").addEventListener("change", event => {
  const value = event.target.value;
  const mode = value === "default" ? (state.easier.includes(selectedWeek) ? "short" : "plan") : value;
  renderWorkoutDetails(activeWorkout, mode);
});
byId("workout-form").addEventListener("submit", event => {
  event.preventDefault();
  const { key } = activeWorkout;
  const value = new FormData(event.currentTarget).get("adjustment");
  workoutDialog.close();
  save("Workout adjustment saved.", { kind: "adjustments", key, value: value === "default" ? null : value },
    `[data-workout="${key}"]`);
});

document.querySelectorAll("[data-close]").forEach(button => {
  button.addEventListener("click", () => button.closest("dialog").close());
});
document.querySelectorAll("[data-terrain]").forEach(button => {
  button.addEventListener("click", () => {
    const value = button.dataset.terrain;
    save(`Run setting changed to ${value}.`, { kind: "terrain", value }, `[data-terrain="${value}"]`);
  });
});

byId("retry-sync").addEventListener("click", () => {
  if (retryChange) save(retryChange.message, retryChange.change, retryChange.restoreFocus);
  else loadPlan();
});

byId("import-progress").addEventListener("click", () => {
  if (legacyPlan) save("Browser progress imported.", { kind: "import", value: legacyPlan });
});

countdown();
render();
loadPlan();
