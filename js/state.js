// Deterministic Node-testable state machine for 7 Days Cat-Sitting 3D
import { NIGHTS, ENDINGS, CHORE_META } from "./data.js";

export const STORAGE_KEY = "roblox_7days_cat_sitting_v1";

function syncStalkerHazard(state) {
  const def = getNightDef(state.nightIndex);
  const rt = state.runtime;
  rt.stalkerActive = Boolean(def.hazards.stalkerWindow) && !(rt.curtainsClosed && rt.doorLocked);
}

export function createNightRuntime(nightIndex) {
  const def = NIGHTS[Math.max(0, Math.min(NIGHTS.length - 1, nightIndex))];
  return {
    choresDone: {},
    litterPiles: [false, false, false, false, false],
    litterScooped: 0,
    litterTotal: 5,
    fridgeOpen: Boolean(def.hazards.fridgeOpen),
    curtainsClosed: false,
    doorLocked: false,
    tvOn: Boolean(def.hazards.tvStatic),
    lightsOn: true,
    stalkerActive: Boolean(def.hazards.stalkerWindow),
    catFed: false,
    catPlayed: false,
    photoTaken: false,
    mailboxChecked: false,
    microwaveHeated: false,
  };
}

export function createInitialState() {
  return {
    nightIndex: 0,
    currentRoom: "kitchen",
    soundEnabled: true,
    completedNights: {},
    discoveredEndings: {},
    activeEnding: null,
    previewingEnding: false,
    phoneOpen: false,
    cameraMode: false,
    litterOpen: false,
    runtime: createNightRuntime(0),
  };
}

export function getNightDef(index) {
  const clamped = Math.max(0, Math.min(NIGHTS.length - 1, Number(index) || 0));
  return NIGHTS[clamped];
}

export function selectNight(state, index) {
  const def = getNightDef(index);
  state.nightIndex = def.night - 1;
  state.runtime = createNightRuntime(state.nightIndex);
  state.activeEnding = null;
  state.previewingEnding = false;
  state.cameraMode = false;
  state.litterOpen = false;
  state.currentRoom = "kitchen";
  return def;
}

export function getNightProgressRatio(state) {
  const def = getNightDef(state.nightIndex);
  if (!def.chores.length) return 1;
  let done = 0;
  for (const c of def.chores) {
    if (state.runtime.choresDone[c]) done += 1;
  }
  return done / def.chores.length;
}

export function getNextPendingChore(state) {
  const def = getNightDef(state.nightIndex);
  for (const c of def.chores) {
    if (!state.runtime.choresDone[c]) return c;
  }
  return null;
}

// Idempotent setter used by Phone checklist and Hotbar buttons so completed chores are never undone
export function setChore(state, choreId, done = true) {
  const rt = state.runtime;
  let changed = false;

  switch (choreId) {
    case "feed":
      if (rt.catFed !== done) {
        rt.catFed = done;
        rt.choresDone.feed = done;
        changed = true;
      }
      break;
    case "litter":
      if (done && rt.litterScooped < rt.litterTotal) {
        rt.litterPiles = rt.litterPiles.map(() => true);
        rt.litterScooped = rt.litterTotal;
        rt.choresDone.litter = true;
        changed = true;
      } else if (!done && rt.litterScooped > 0) {
        rt.litterPiles = rt.litterPiles.map(() => false);
        rt.litterScooped = 0;
        rt.choresDone.litter = false;
        changed = true;
      }
      break;
    case "play":
      if (rt.catPlayed !== done) {
        rt.catPlayed = done;
        rt.choresDone.play = done;
        changed = true;
      }
      break;
    case "photo":
      if (rt.photoTaken !== done) {
        rt.photoTaken = done;
        rt.choresDone.photo = done;
        changed = true;
      }
      break;
    case "mailbox":
      if (rt.mailboxChecked !== done) {
        rt.mailboxChecked = done;
        rt.choresDone.mailbox = done;
        changed = true;
      }
      break;
    case "microwave":
      if (rt.microwaveHeated !== done) {
        rt.microwaveHeated = done;
        rt.choresDone.microwave = done;
        changed = true;
      }
      break;
    case "fridge": {
      const targetOpen = !done;
      if (rt.fridgeOpen !== targetOpen || Boolean(rt.choresDone.fridge) !== done) {
        rt.fridgeOpen = targetOpen;
        rt.choresDone.fridge = done;
        changed = true;
      }
      break;
    }
    case "tv": {
      const targetOn = !done;
      if (rt.tvOn !== targetOn || Boolean(rt.choresDone.tv) !== done) {
        rt.tvOn = targetOn;
        rt.choresDone.tv = done;
        changed = true;
      }
      break;
    }
    case "curtains":
      if (rt.curtainsClosed !== done || Boolean(rt.choresDone.curtains) !== done) {
        rt.curtainsClosed = done;
        rt.choresDone.curtains = done;
        syncStalkerHazard(state);
        changed = true;
      }
      break;
    case "door":
      if (rt.doorLocked !== done || Boolean(rt.choresDone.door) !== done) {
        rt.doorLocked = done;
        rt.choresDone.door = done;
        syncStalkerHazard(state);
        changed = true;
      }
      break;
    case "lights": {
      const targetOn = !done;
      if (rt.lightsOn !== targetOn || Boolean(rt.choresDone.lights) !== done) {
        rt.lightsOn = targetOn;
        rt.choresDone.lights = done;
        changed = true;
      }
      break;
    }
    default:
      break;
  }

  return { changed, allDone: getNightProgressRatio(state) >= 1 };
}

// Direct 3D world interaction (toggles reversible house fixtures like fridge/tv/curtains/door/lights)
export function performChore(state, choreId) {
  const rt = state.runtime;
  switch (choreId) {
    case "fridge":
      return setChore(state, "fridge", rt.fridgeOpen);
    case "tv":
      return setChore(state, "tv", rt.tvOn);
    case "curtains":
      return setChore(state, "curtains", !rt.curtainsClosed);
    case "door":
      return setChore(state, "door", !rt.doorLocked);
    case "lights":
      return setChore(state, "lights", rt.lightsOn);
    default:
      return setChore(state, choreId, true);
  }
}

export function microwaveWithFoil(state) {
  return triggerEnding(state, "blackhole");
}

export function scoopOnePoop(state, pileIndex = null) {
  const rt = state.runtime;
  if (!Array.isArray(rt.litterPiles) || rt.litterPiles.length !== rt.litterTotal) {
    rt.litterPiles = Array.from({ length: rt.litterTotal }, (_, i) => i < rt.litterScooped);
  }
  let idx = pileIndex;
  if (idx === null || idx === undefined) {
    idx = rt.litterPiles.findIndex((s) => !s);
  }
  if (idx < 0 || idx >= rt.litterTotal || rt.litterPiles[idx]) {
    return { scooped: rt.litterScooped, done: rt.litterScooped >= rt.litterTotal, changed: false };
  }
  rt.litterPiles[idx] = true;
  rt.litterScooped = rt.litterPiles.filter(Boolean).length;
  const done = rt.litterScooped >= rt.litterTotal;
  if (done) rt.choresDone.litter = true;
  return { scooped: rt.litterScooped, done, changed: true };
}

export function triggerEnding(state, endingId) {
  const ending = ENDINGS[endingId];
  if (!ending) return null;
  state.activeEnding = ending.id;
  state.previewingEnding = false;
  state.discoveredEndings[ending.id] = true;
  state.phoneOpen = false;
  state.cameraMode = false;
  state.litterOpen = false;
  return ending;
}

// Read-only ending preview for gallery browsing — never awards permanent unlocks
export function previewEnding(state, endingId) {
  const ending = ENDINGS[endingId];
  if (!ending) return null;
  state.activeEnding = ending.id;
  state.previewingEnding = true;
  state.phoneOpen = false;
  state.cameraMode = false;
  state.litterOpen = false;
  return ending;
}

// Sleep / End Night enforces all Cat Rules AND requires every night chore to be complete!
export function attemptSleep(state) {
  const def = getNightDef(state.nightIndex);
  const rt = state.runtime;

  if (rt.fridgeOpen) {
    return { status: "failed", ending: triggerEnding(state, "cold_as_ice") };
  }
  if (def.chores.includes("litter") && !rt.choresDone.litter) {
    return { status: "failed", ending: triggerEnding(state, "stinky") };
  }
  if (
    (def.chores.includes("curtains") && !rt.curtainsClosed) ||
    (def.chores.includes("tv") && rt.tvOn) ||
    (def.hazards.lightsHazard && def.chores.includes("lights") && rt.lightsOn)
  ) {
    return { status: "failed", ending: triggerEnding(state, "ancy") };
  }
  if (def.chores.includes("door") && !rt.doorLocked) {
    return { status: "failed", ending: triggerEnding(state, "evicted") };
  }
  if (def.chores.includes("feed") && !rt.catFed) {
    return { status: "failed", ending: triggerEnding(state, "fired") };
  }

  // Enforce remaining non-lethal chores (play, photo, mailbox, microwave) before advancing
  const pending = getNextPendingChore(state);
  if (pending) {
    return { status: "incomplete", pending };
  }

  // Night survived!
  state.completedNights[def.night] = true;
  if (countCompletedNights(state) >= NIGHTS.length) {
    return { status: "victory", ending: triggerEnding(state, "victory") };
  }
  // Advance to next night (or first uncompleted night if Night 7 was finished out of order)
  if (state.nightIndex < NIGHTS.length - 1) {
    const nextDef = selectNight(state, state.nightIndex + 1);
    return { status: "next_night", nextNight: nextDef.night };
  }
  const missingIdx = NIGHTS.findIndex((n) => !state.completedNights[n.night]);
  const nextDef = selectNight(state, missingIdx >= 0 ? missingIdx : 0);
  return { status: "next_night", nextNight: nextDef.night, remainingNights: NIGHTS.length - countCompletedNights(state) };
}

export function reviveFromEnding(state) {
  const prevEnding = state.activeEnding;
  const wasPreview = state.previewingEnding;
  state.activeEnding = null;
  state.previewingEnding = false;

  if (wasPreview) {
    return state.nightIndex;
  }
  if (prevEnding === "victory") {
    selectNight(state, 0);
    return state.nightIndex;
  }
  // Fix the specific rule break that triggered the fail ending so Revive grants a real second chance
  if (prevEnding === "cold_as_ice") setChore(state, "fridge", true);
  else if (prevEnding === "stinky") setChore(state, "litter", true);
  else if (prevEnding === "evicted") setChore(state, "door", true);
  else if (prevEnding === "fired") setChore(state, "feed", true);
  else if (prevEnding === "ancy") {
    const def = getNightDef(state.nightIndex);
    if (def.chores.includes("curtains")) setChore(state, "curtains", true);
    if (def.chores.includes("tv")) setChore(state, "tv", true);
    if (def.hazards.lightsHazard && def.chores.includes("lights")) setChore(state, "lights", true);
  }
  return state.nightIndex;
}

export function completeCurrentNightChores(state) {
  const def = getNightDef(state.nightIndex);
  for (const c of def.chores) {
    setChore(state, c, true);
  }
  if (state.runtime.fridgeOpen) setChore(state, "fridge", true);
  if (state.runtime.tvOn) setChore(state, "tv", true);
  if (def.hazards.lightsHazard && state.runtime.lightsOn) setChore(state, "lights", true);
  if (def.hazards.stalkerWindow) {
    setChore(state, "curtains", true);
    setChore(state, "door", true);
  }
}

export function getChoreRoom(choreId) {
  return CHORE_META[choreId]?.room || "kitchen";
}

export function countCompletedNights(state) {
  return NIGHTS.reduce((acc, n) => acc + (state.completedNights[n.night] ? 1 : 0), 0);
}

export function saveState(state, storage = typeof localStorage !== "undefined" ? localStorage : null) {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({
      nightIndex: state.nightIndex,
      soundEnabled: state.soundEnabled,
      completedNights: state.completedNights,
      discoveredEndings: state.discoveredEndings,
    }));
    return true;
  } catch {
    return false;
  }
}

export function loadState(storage = typeof localStorage !== "undefined" ? localStorage : null) {
  const fresh = createInitialState();
  if (!storage) return fresh;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return fresh;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return fresh;
    const idx = Math.max(0, Math.min(NIGHTS.length - 1, Number(parsed.nightIndex) || 0));
    fresh.nightIndex = idx;
    fresh.soundEnabled = parsed.soundEnabled !== false;
    fresh.completedNights = { ...(parsed.completedNights || {}) };
    fresh.discoveredEndings = { ...(parsed.discoveredEndings || {}) };
    fresh.runtime = createNightRuntime(idx);
    return fresh;
  } catch {
    return fresh;
  }
}
