import test from "node:test";
import assert from "node:assert/strict";
import { NIGHTS, ENDINGS, ROOMS, classifyRoomCoords } from "../js/data.js";
import {
  STORAGE_KEY,
  createInitialState,
  getNightDef,
  selectNight,
  getNightProgressRatio,
  getNextPendingChore,
  setChore,
  performChore,
  microwaveWithFoil,
  scoopOnePoop,
  triggerEnding,
  previewEnding,
  attemptSleep,
  reviveFromEnding,
  completeCurrentNightChores,
  getChoreRoom,
  countCompletedNights,
  saveState,
  loadState,
} from "../js/state.js";

test("initial state defines all 7 nights and every room preset classifies to its own room", () => {
  assert.equal(NIGHTS.length, 7);
  assert.equal(ROOMS.length, 6);
  for (const r of ROOMS) {
    assert.equal(classifyRoomCoords(r.camPos[0], r.camPos[2]), r.id, `Preset mismatch for ${r.id}`);
  }
  const s = createInitialState();
  assert.equal(s.nightIndex, 0);
  assert.equal(getNightDef(-1).night, 1);
  assert.equal(getNightDef(99).night, 7);
  assert.equal(getNightProgressRatio(s), 0);
  assert.equal(getNextPendingChore(s), "feed");
  assert.equal(getChoreRoom("litter"), "laundry");
  assert.equal(getChoreRoom("unknown"), "kitchen");
});

test("skipping any single chore on any of the 7 nights blocks advancing", () => {
  for (let nIdx = 0; nIdx < NIGHTS.length; nIdx++) {
    const def = NIGHTS[nIdx];
    for (const skipped of def.chores) {
      const s = createInitialState();
      selectNight(s, nIdx);
      completeCurrentNightChores(s);
      // Undo just this one chore
      setChore(s, skipped, false);
      const res = attemptSleep(s);
      assert.notEqual(
        res.status,
        "next_night",
        `Night ${def.night} must NOT advance when '${skipped}' is skipped`
      );
      assert.notEqual(
        res.status,
        "victory",
        `Night ${def.night} must NOT award victory when '${skipped}' is skipped`
      );
    }
  }
});

test("idempotent setChore never undoes progress, stalker reappears if curtains reopen, and litter preserves pile identity", () => {
  const s = createInitialState();
  selectNight(s, 2); // Night 3: stalkerWindow = true, tvStatic = true
  assert.equal(s.runtime.stalkerActive, true);

  // setChore is strictly idempotent
  assert.equal(setChore(s, "door", true).changed, true);
  assert.equal(setChore(s, "door", true).changed, false);
  assert.equal(s.runtime.doorLocked, true);

  assert.equal(setChore(s, "curtains", true).changed, true);
  assert.equal(s.runtime.stalkerActive, false);

  // Reopening curtains directly in 3D restores stalkerActive so visual and Ancy rule always agree
  performChore(s, "curtains");
  assert.equal(s.runtime.curtainsClosed, false);
  assert.equal(s.runtime.stalkerActive, true);

  // Litter tray preserves exact pile identity and rejects duplicate scoops
  selectNight(s, 0);
  const p5 = scoopOnePoop(s, 4);
  assert.equal(p5.changed, true);
  assert.equal(p5.scooped, 1);
  assert.deepEqual(s.runtime.litterPiles, [false, false, false, false, true]);
  const dup = scoopOnePoop(s, 4);
  assert.equal(dup.changed, false);
  assert.equal(dup.scooped, 1);
  for (let i = 0; i < 4; i++) scoopOnePoop(s, i);
  assert.equal(s.runtime.choresDone.litter, true);
});

test("Ignoring Cat Rules triggers all 6 fail endings (including lightsHazard & microwaveWithFoil) and Revive fixes broken rule", () => {
  const s = createInitialState();

  // 1. Cold as Ice (Night 2 fridge open) + Revive closes fridge
  selectNight(s, 1);
  assert.equal(s.runtime.fridgeOpen, true);
  const rIce = attemptSleep(s);
  assert.equal(rIce.status, "failed");
  assert.equal(rIce.ending.id, "cold_as_ice");
  assert.equal(s.discoveredEndings.cold_as_ice, true);
  reviveFromEnding(s);
  assert.equal(s.activeEnding, null);
  assert.equal(s.runtime.fridgeOpen, false);

  // 2. Uh oh Stinky
  const rStink = attemptSleep(s);
  assert.equal(rStink.ending.id, "stinky");
  reviveFromEnding(s);
  assert.equal(s.runtime.choresDone.litter, true);

  // 3. Evicted
  const rEvict = attemptSleep(s);
  assert.equal(rEvict.ending.id, "evicted");
  reviveFromEnding(s);
  assert.equal(s.runtime.doorLocked, true);

  // 4. Fired
  const rFired = attemptSleep(s);
  assert.equal(rFired.ending.id, "fired");
  reviveFromEnding(s);
  assert.equal(s.runtime.catFed, true);

  // 5. Ancy via lightsHazard on Night 5
  selectNight(s, 4);
  completeCurrentNightChores(s);
  setChore(s, "lights", false);
  const rLights = attemptSleep(s);
  assert.equal(rLights.status, "failed");
  assert.equal(rLights.ending.id, "ancy");
  reviveFromEnding(s);
  assert.equal(s.runtime.lightsOn, false);

  // 6. Blackhole via microwaveWithFoil
  const bh = microwaveWithFoil(s);
  assert.equal(bh.id, "blackhole");
  assert.equal(bh.title, ENDINGS.blackhole.title);
  assert.equal(triggerEnding(s, "missing_id"), null);
});

test("gallery previewEnding is read-only and Victory requires all 7 nights completed", () => {
  const s = createInitialState();
  const prev = previewEnding(s, "ancy");
  assert.equal(prev.id, "ancy");
  assert.equal(s.previewingEnding, true);
  assert.equal(Boolean(s.discoveredEndings.ancy), false);
  reviveFromEnding(s);
  assert.equal(s.activeEnding, null);

  // Completing ONLY Night 7 must NOT award 7-Night Victory
  selectNight(s, 6);
  completeCurrentNightChores(s);
  const partial = attemptSleep(s);
  assert.equal(partial.status, "next_night");
  assert.equal(partial.nextNight, 1);
  assert.equal(countCompletedNights(s), 1);

  // Completing Nights 1..6 now brings total to 7/7 and awards Victory!
  for (let i = 0; i < 6; i++) {
    selectNight(s, i);
    completeCurrentNightChores(s);
    const res = attemptSleep(s);
    if (i < 5) {
      assert.equal(res.status, "next_night");
    } else {
      assert.equal(res.status, "victory");
      assert.equal(res.ending.id, "victory");
    }
  }
  assert.equal(countCompletedNights(s), 7);

  reviveFromEnding(s);
  assert.equal(s.nightIndex, 0);

  const map = new Map();
  const mock = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
  assert.equal(saveState(s, mock), true);
  const loaded = loadState(mock);
  assert.equal(loaded.completedNights[7], true);

  mock.setItem(STORAGE_KEY, "{broken json");
  assert.equal(loadState(mock).nightIndex, 0);
  assert.equal(saveState(s, null), false);
});
