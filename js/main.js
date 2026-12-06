// Main instant-play controller for 7 Days Cat-Sitting 3D
// Floating-pill wordless UI, occlusion-aware 3D interaction, smartphone rules, litter scoop game, & 6 endings

import { ROOMS, NIGHTS, ENDINGS, CHORE_META, HOTBAR_ACTIONS } from "./data.js";
import {
  createInitialState,
  loadState,
  saveState,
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
} from "./state.js";
import { CatSittingAudio } from "./audio.js";
import { CatSittingWorld } from "./world.js";

const canvas = document.getElementById("game-canvas");
const vfxOverlay = document.getElementById("vfx-overlay");
const toastPill = document.getElementById("toast-pill");
const btnPrev = document.getElementById("btn-prev");
const btnNext = document.getElementById("btn-next");
const btnProgress = document.getElementById("btn-progress");
const btnGallery = document.getElementById("btn-gallery");
const btnGalleryClose = document.getElementById("btn-gallery-close");
const btnSound = document.getElementById("btn-sound");
const iconSoundOn = document.getElementById("icon-sound-on");
const iconSoundOff = document.getElementById("icon-sound-off");
const btnReset = document.getElementById("btn-reset");
const resetModal = document.getElementById("reset-modal");
const btnResetNo = document.getElementById("btn-reset-no");
const btnResetYes = document.getElementById("btn-reset-yes");
const nightDot = document.getElementById("night-dot");
const nightCounter = document.getElementById("night-counter");
const progressFill = document.getElementById("progress-fill");
const toolPill = document.getElementById("tool-pill");

const phoneOverlay = document.getElementById("phone-overlay");
const phoneFeed = document.getElementById("phone-feed");
const btnPhoneClose = document.getElementById("btn-phone-close");
const btnPhoneSnap = document.getElementById("btn-phone-snap");

const cameraFrame = document.getElementById("camera-frame");
const btnShutter = document.getElementById("btn-shutter");

const litterOverlay = document.getElementById("litter-overlay");
const litterCount = document.getElementById("litter-count");
const litterTray = document.getElementById("litter-tray");
const btnLitterClose = document.getElementById("btn-litter-close");

const microwaveModal = document.getElementById("microwave-modal");
const btnMicroSafe = document.getElementById("btn-micro-safe");
const btnMicroFoil = document.getElementById("btn-micro-foil");

const galleryOverlay = document.getElementById("gallery-overlay");
const galleryGrid = document.getElementById("gallery-grid");
const tabNights = document.getElementById("tab-nights");
const tabRooms = document.getElementById("tab-rooms");
const tabEndings = document.getElementById("tab-endings");

const endingOverlay = document.getElementById("ending-overlay");
const endingTag = document.getElementById("ending-tag");
const endingEmoji = document.getElementById("ending-emoji");
const endingTitle = document.getElementById("ending-title");
const endingSub = document.getElementById("ending-sub");
const btnEndingRestart = document.getElementById("btn-ending-restart");
const btnEndingRevive = document.getElementById("btn-ending-revive");
const btnEndingLobby = document.getElementById("btn-ending-lobby");

const moveJoystick = document.getElementById("move-joystick");
const joystickKnob = document.getElementById("joystick-knob");

let state = loadState();
const audio = new CatSittingAudio();
audio.setEnabled(state.soundEnabled);
const world = new CatSittingWorld(canvas);
let galleryTab = "nights";
let rafId = null;
let toastTimer = null;
let lastFocusEl = null;

const keys = new Set();
const drag = { active: false, pointerId: null, moved: false, startX: 0, startY: 0, lastX: 0, lastY: 0 };
const joy = { active: false, pointerId: null, x: 0, y: 0, maxR: 34 };
const hotbarButtons = new Map();

function showToast(msg, durationMs = 1700) {
  toastPill.textContent = msg;
  toastPill.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastPill.classList.add("hidden"), durationMs);
}

function flashVfx(cls, durationMs = 650) {
  vfxOverlay.className = `vfx-overlay ${cls}`;
  if (durationMs > 0) {
    setTimeout(() => {
      if (!state.activeEnding) vfxOverlay.className = "vfx-overlay";
    }, durationMs);
  }
}

function goRoom(roomId, instant = false) {
  state.currentRoom = roomId;
  world.focusRoom(roomId, instant);
}

// Topmost blocking modal in z-order (highest first)
function getTopModal() {
  if (!endingOverlay.classList.contains("hidden")) return endingOverlay;
  if (!resetModal.classList.contains("hidden")) return resetModal;
  if (!microwaveModal.classList.contains("hidden")) return microwaveModal;
  if (!galleryOverlay.classList.contains("hidden")) return galleryOverlay;
  if (!litterOverlay.classList.contains("hidden")) return litterOverlay;
  return null;
}

function isBlockingModalOpen() {
  return getTopModal() !== null;
}

function rememberFocus() {
  if (document.activeElement && document.activeElement !== document.body) {
    lastFocusEl = document.activeElement;
  }
}

function restoreFocus() {
  if (lastFocusEl && typeof lastFocusEl.focus === "function" && document.contains(lastFocusEl)) {
    lastFocusEl.focus();
  }
  lastFocusEl = null;
}

function getFocusable(container) {
  return Array.from(
    container.querySelectorAll('button:not([disabled]):not(.hidden), [tabindex]:not([tabindex="-1"])')
  ).filter((el) => el.offsetParent !== null);
}

function updateTopHUD() {
  const def = getNightDef(state.nightIndex);
  const ratio = getNightProgressRatio(state);
  btnPrev.disabled = state.nightIndex <= 0;
  btnNext.disabled = state.nightIndex >= NIGHTS.length - 1;
  nightCounter.textContent = `N${def.night}/7`;
  progressFill.style.width = `${Math.max(10, Math.round(ratio * 100))}%`;
  nightDot.className = `night-dot ${state.runtime.stalkerActive || state.runtime.fridgeOpen ? "danger" : ""}`;

  btnSound.setAttribute("aria-pressed", String(state.soundEnabled));
  iconSoundOn.classList.toggle("hidden", !state.soundEnabled);
  iconSoundOff.classList.toggle("hidden", state.soundEnabled);
}

// Create hotbar buttons once and update classes in-place to preserve keyboard focus
function initHotbar() {
  toolPill.innerHTML = "";
  hotbarButtons.clear();
  for (const act of HOTBAR_ACTIONS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tool-btn";
    btn.setAttribute("aria-label", act.label);
    btn.title = act.label;
    btn.textContent = act.icon;
    btn.dataset.action = act.id;
    btn.addEventListener("click", () => handleHotbarAction(act.id));
    toolPill.appendChild(btn);
    hotbarButtons.set(act.id, btn);
  }
}

function renderHotbar() {
  if (!hotbarButtons.size) initHotbar();
  const nextChore = getNextPendingChore(state);
  const allDone = !nextChore;
  const rt = state.runtime;
  const def = getNightDef(state.nightIndex);

  const securityChores = ["fridge", "curtains", "door", "tv", "lights", "mailbox", "microwave"];
  const pendingSecurity = def.chores.filter((c) => securityChores.includes(c) && !rt.choresDone[c]);

  for (const act of HOTBAR_ACTIONS) {
    const btn = hotbarButtons.get(act.id);
    if (!btn) continue;
    btn.className = "tool-btn";

    if (act.id === "phone" && state.phoneOpen) btn.classList.add("active");
    if (act.id === "photo" && state.cameraMode) btn.classList.add("active");
    if (act.id === "feed" && rt.catFed) btn.classList.add("done");
    if (act.id === "litter" && rt.choresDone.litter) btn.classList.add("done");
    if (act.id === "play" && rt.catPlayed) btn.classList.add("done");
    if (act.id === "photo" && rt.photoTaken) btn.classList.add("done");
    if (act.id === "security" && pendingSecurity.length === 0 && !rt.fridgeOpen && !rt.stalkerActive) {
      btn.classList.add("done");
    }

    if (
      (act.id === "feed" && nextChore === "feed") ||
      (act.id === "litter" && nextChore === "litter") ||
      (act.id === "play" && nextChore === "play") ||
      (act.id === "photo" && nextChore === "photo") ||
      (act.id === "security" && securityChores.includes(nextChore))
    ) {
      btn.classList.add("recommended");
    }
    if (act.id === "security" && (rt.stalkerActive || rt.fridgeOpen)) {
      btn.classList.add("danger-alert");
    }
    if (act.id === "sleep" && allDone) {
      btn.classList.add("sleep-ready");
    }
  }
}

function syncCameraOverlay() {
  const open = Boolean(state.cameraMode);
  cameraFrame.classList.toggle("hidden", !open);
  cameraFrame.setAttribute("aria-hidden", String(!open));
  btnShutter.tabIndex = open ? 0 : -1;
}

function renderPhone() {
  phoneOverlay.classList.toggle("hidden", !state.phoneOpen);
  if (!state.phoneOpen) return;
  const def = getNightDef(state.nightIndex);
  phoneFeed.innerHTML = "";

  for (const choreId of def.chores) {
    const meta = CHORE_META[choreId];
    const done = Boolean(state.runtime.choresDone[choreId]);
    const item = document.createElement("button");
    item.type = "button";
    item.className = `phone-msg ${done ? "done" : ""}`;
    item.innerHTML = `<span>${meta.icon} ${meta.label}</span><span>${done ? "✓" : "→"}</span>`;
    item.addEventListener("click", () => {
      audio.playClick();
      goRoom(meta.room);
      if (choreId === "litter") {
        openLitterGame();
      } else if (choreId === "photo") {
        openCameraMode();
      } else if (choreId === "microwave" && !done) {
        openMicrowaveModal();
      } else if (!done) {
        // Idempotent setter: phone checklist NEVER un-completes an already checked chore
        setChore(state, choreId, true);
        audio.playMeow();
        syncAllUI();
      }
    });
    phoneFeed.appendChild(item);
  }
}

function openCameraMode() {
  state.cameraMode = true;
  state.phoneOpen = false;
  phoneOverlay.classList.add("hidden");
  goRoom("kitchen");
  syncCameraOverlay();
  renderHotbar();
}

function closeCameraMode() {
  state.cameraMode = false;
  syncCameraOverlay();
  renderHotbar();
}

function openLitterGame() {
  rememberFocus();
  keys.clear();
  resetJoystick();
  state.litterOpen = true;
  goRoom("laundry");
  litterOverlay.classList.remove("hidden");
  renderLitterTray();
  const firstPile = litterTray.querySelector("button:not([disabled])") || btnLitterClose;
  firstPile.focus();
}

function closeLitterGame() {
  state.litterOpen = false;
  litterOverlay.classList.add("hidden");
  restoreFocus();
}

function renderLitterTray() {
  const rt = state.runtime;
  litterCount.textContent = `${rt.litterScooped}/${rt.litterTotal}`;
  litterTray.innerHTML = "";
  const coords = [
    [16, 18], [58, 22], [38, 48], [18, 66], [68, 62],
  ];
  for (let i = 0; i < rt.litterTotal; i++) {
    const isScooped = Boolean(rt.litterPiles[i]);
    const pile = document.createElement("button");
    pile.type = "button";
    pile.className = "poop-pile";
    if (isScooped) {
      pile.classList.add("scooped");
      pile.disabled = true;
      pile.tabIndex = -1;
    }
    pile.style.left = `${coords[i][0]}%`;
    pile.style.top = `${coords[i][1]}%`;
    pile.textContent = "💩";
    pile.setAttribute("aria-label", `Scoop pile ${i + 1}`);
    pile.addEventListener("click", () => {
      if (pile.disabled) return;
      const res = scoopOnePoop(state, i);
      if (!res.changed) return;
      audio.playScoop();
      pile.classList.add("scooped");
      pile.disabled = true;
      pile.tabIndex = -1;
      litterCount.textContent = `${res.scooped}/${rt.litterTotal}`;
      if (res.done) {
        audio.playNightClear();
        setTimeout(() => {
          closeLitterGame();
          syncAllUI();
        }, 260);
      } else {
        syncAllUI();
      }
    });
    litterTray.appendChild(pile);
  }
}

function openMicrowaveModal() {
  rememberFocus();
  keys.clear();
  resetJoystick();
  goRoom("kitchen");
  microwaveModal.classList.remove("hidden");
  btnMicroSafe.focus();
}

function closeMicrowaveModal() {
  microwaveModal.classList.add("hidden");
  restoreFocus();
}

function showEnding(ending) {
  if (!ending) return;
  rememberFocus();
  keys.clear();
  resetJoystick();
  microwaveModal.classList.add("hidden");
  litterOverlay.classList.add("hidden");
  galleryOverlay.classList.add("hidden");
  syncCameraOverlay();
  audio[ending.victory ? "playNightClear" : "playSpookySting"]();
  if (ending.vfx) flashVfx(ending.vfx, 0);
  endingTag.textContent = ending.victory ? "VICTORY" : (state.previewingEnding ? "PREVIEW" : "FAILED");
  endingTag.className = `ending-tag ${ending.victory ? "victory" : ""}`;
  endingEmoji.textContent = ending.emoji;
  endingTitle.textContent = ending.title;
  endingSub.textContent = ending.sub;
  endingOverlay.classList.remove("hidden");
  btnEndingRestart.focus();
  saveState(state);
  updateTopHUD();
}

function hideEnding() {
  endingOverlay.classList.add("hidden");
  vfxOverlay.className = "vfx-overlay";
  restoreFocus();
}

function handleHotbarAction(actionId) {
  if (isBlockingModalOpen()) return;
  if (actionId === "phone") {
    audio.playPhonePing();
    state.phoneOpen = !state.phoneOpen;
    if (state.phoneOpen) closeCameraMode();
    renderPhone();
    renderHotbar();
    return;
  }
  if (actionId === "photo") {
    audio.playClick();
    if (state.cameraMode) closeCameraMode();
    else openCameraMode();
    return;
  }
  if (actionId === "feed") {
    goRoom("kitchen");
    setChore(state, "feed", true);
    audio.playMeow();
    syncAllUI();
    return;
  }
  if (actionId === "litter") {
    audio.playClick();
    openLitterGame();
    return;
  }
  if (actionId === "play") {
    goRoom("living");
    setChore(state, "play", true);
    audio.playMeow();
    syncAllUI();
    return;
  }
  if (actionId === "security") {
    // Idempotent smart security/house button: completes next pending security/appliance chore without ever undoing progress
    const securityList = ["fridge", "curtains", "door", "tv", "lights", "mailbox", "microwave"];
    const def = getNightDef(state.nightIndex);
    const nextPending = def.chores.find((c) => securityList.includes(c) && !state.runtime.choresDone[c]);
    const target = nextPending
      || (state.runtime.fridgeOpen ? "fridge" : null)
      || (state.runtime.stalkerActive && !state.runtime.curtainsClosed ? "curtains" : null)
      || (state.runtime.stalkerActive && !state.runtime.doorLocked ? "door" : null);

    if (!target) {
      audio.playClick();
      showToast("All house security chores done ✓");
      return;
    }
    goRoom(getChoreRoom(target));
    if (target === "microwave") {
      openMicrowaveModal();
      return;
    }
    setChore(state, target, true);
    audio.playClick();
    syncAllUI();
    return;
  }
  if (actionId === "sleep") {
    goRoom("bedroom");
    const res = attemptSleep(state);
    if (res.status === "failed" || res.status === "victory") {
      showEnding(res.ending);
    } else if (res.status === "incomplete") {
      audio.playClick();
      const meta = CHORE_META[res.pending];
      showToast(`Finish ${meta ? `${meta.icon} ${meta.label}` : "all chores"} before sleeping!`);
      syncAllUI();
    } else {
      audio.playNightClear();
      goRoom("kitchen");
      if (res.remainingNights) {
        showToast(`Night cleared! ${res.remainingNights} night(s) left for 7-Night Badge`);
      }
      syncAllUI();
    }
  }
}

function handleWorldInteract(interactId) {
  if (!interactId || isBlockingModalOpen()) return;
  if (interactId === "cat") {
    audio.playMeow();
    if (state.cameraMode) {
      snapPhoto();
    }
    return;
  }
  if (interactId === "litter") {
    openLitterGame();
    return;
  }
  if (interactId === "microwave") {
    openMicrowaveModal();
    return;
  }
  if (interactId === "sleep") {
    handleHotbarAction("sleep");
    return;
  }
  performChore(state, interactId);
  audio.playClick();
  syncAllUI();
}

function snapPhoto() {
  if (!state.cameraMode) return;
  if (!world.isCatInView()) {
    audio.playClick();
    showToast("Aim the viewfinder at the Top-Hat Cat!");
    return;
  }
  audio.playCameraShutter();
  flashVfx("flash", 220);
  setChore(state, "photo", true);
  setTimeout(() => {
    closeCameraMode();
    syncAllUI();
  }, 240);
}

function renderGallery() {
  tabNights.classList.toggle("active", galleryTab === "nights");
  tabRooms.classList.toggle("active", galleryTab === "rooms");
  tabEndings.classList.toggle("active", galleryTab === "endings");
  tabNights.setAttribute("aria-selected", String(galleryTab === "nights"));
  tabRooms.setAttribute("aria-selected", String(galleryTab === "rooms"));
  tabEndings.setAttribute("aria-selected", String(galleryTab === "endings"));
  galleryGrid.innerHTML = "";

  if (galleryTab === "nights") {
    for (const n of NIGHTS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tile-card";
      if (n.night - 1 === state.nightIndex) btn.classList.add("current");
      if (state.completedNights[n.night]) btn.classList.add("done");
      btn.innerHTML = `<span class="tile-emoji">${n.icon}</span><span class="tile-label">Night ${n.night}</span>`;
      btn.addEventListener("click", () => {
        audio.playClick();
        selectNight(state, n.night - 1);
        goRoom("kitchen", true);
        closeGallery();
        syncAllUI();
      });
      galleryGrid.appendChild(btn);
    }
  } else if (galleryTab === "rooms") {
    for (const r of ROOMS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tile-card";
      if (state.currentRoom === r.id) btn.classList.add("current");
      btn.innerHTML = `<span class="tile-emoji">${r.icon}</span><span class="tile-label">${r.label}</span>`;
      btn.addEventListener("click", () => {
        audio.playClick();
        goRoom(r.id);
        closeGallery();
      });
      galleryGrid.appendChild(btn);
    }
  } else {
    for (const key of ["cold_as_ice", "blackhole", "evicted", "stinky", "ancy", "fired"]) {
      const e = ENDINGS[key];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tile-card";
      if (state.discoveredEndings[e.id]) btn.classList.add("done");
      btn.innerHTML = `<span class="tile-emoji">${e.emoji}</span><span class="tile-label">${e.title}</span>`;
      btn.addEventListener("click", () => {
        galleryOverlay.classList.add("hidden");
        // Read-only preview: browsing gallery never grants permanent badge unlocks!
        showEnding(previewEnding(state, e.id));
      });
      galleryGrid.appendChild(btn);
    }
  }
}

function syncAllUI() {
  saveState(state);
  updateTopHUD();
  renderHotbar();
  renderPhone();
  syncCameraOverlay();
}

function updateJoystickFromEvent(e) {
  const rect = moveJoystick.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  let dx = e.clientX - cx;
  let dy = e.clientY - cy;
  const dist = Math.hypot(dx, dy);
  if (dist > joy.maxR) {
    dx = (dx / dist) * joy.maxR;
    dy = (dy / dist) * joy.maxR;
  }
  joy.x = dx / joy.maxR;
  joy.y = dy / joy.maxR;
  joystickKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
}

function resetJoystick() {
  joy.active = false;
  joy.pointerId = null;
  joy.x = 0;
  joy.y = 0;
  moveJoystick.classList.remove("active");
  joystickKnob.style.transform = "translate(0px, 0px)";
}

function onJoyDown(e) {
  if (isBlockingModalOpen()) return;
  if (joy.active && joy.pointerId !== e.pointerId) return;
  e.preventDefault();
  e.stopPropagation();
  moveJoystick.setPointerCapture?.(e.pointerId);
  joy.active = true;
  joy.pointerId = e.pointerId;
  moveJoystick.classList.add("active");
  updateJoystickFromEvent(e);
}
function onJoyMove(e) {
  if (!joy.active || e.pointerId !== joy.pointerId) return;
  e.preventDefault();
  updateJoystickFromEvent(e);
}
function onJoyUp(e) {
  if (e.pointerId === joy.pointerId) resetJoystick();
}

function onCanvasDown(e) {
  if (isBlockingModalOpen()) return;
  if (drag.active && drag.pointerId !== e.pointerId) return;
  e.preventDefault();
  canvas.setPointerCapture?.(e.pointerId);
  drag.active = true;
  drag.pointerId = e.pointerId;
  drag.moved = false;
  drag.startX = e.clientX;
  drag.startY = e.clientY;
  drag.lastX = e.clientX;
  drag.lastY = e.clientY;
}
function onCanvasMove(e) {
  if (!drag.active || e.pointerId !== drag.pointerId) return;
  e.preventDefault();
  const dx = e.clientX - drag.lastX;
  const dy = e.clientY - drag.lastY;
  if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 6) {
    drag.moved = true;
  }
  world.rotateLook(-dx * 0.0055, -dy * 0.0045);
  drag.lastX = e.clientX;
  drag.lastY = e.clientY;
}
function onCanvasUp(e) {
  if (drag.active && e.pointerId === drag.pointerId) {
    if (!drag.moved && !isBlockingModalOpen()) {
      const rect = canvas.getBoundingClientRect();
      const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      const hit = world.raycastInteract(ndcX, ndcY);
      if (hit) {
        handleWorldInteract(hit);
      } else if (world.walkToFloorTap(ndcX, ndcY)) {
        state.currentRoom = world.detectRoomFromPos();
      }
    }
    drag.active = false;
    drag.pointerId = null;
  }
}
function onCanvasCancel(e) {
  if (e.pointerId === drag.pointerId) {
    drag.active = false;
    drag.pointerId = null;
  }
}

function closeTopLayer() {
  const modal = getTopModal();
  if (modal === endingOverlay) {
    if (state.previewingEnding) {
      reviveFromEnding(state);
      hideEnding();
    }
    return;
  }
  if (modal === resetModal) { closeResetModal(); return; }
  if (modal === microwaveModal) { closeMicrowaveModal(); return; }
  if (modal === galleryOverlay) { closeGallery(); return; }
  if (modal === litterOverlay) { closeLitterGame(); return; }
  if (state.cameraMode) { closeCameraMode(); return; }
  if (state.phoneOpen) {
    state.phoneOpen = false;
    renderPhone();
    renderHotbar();
  }
}

function onKeyDown(e) {
  const modal = getTopModal();
  if (e.key === "Escape") {
    e.preventDefault();
    closeTopLayer();
    return;
  }
  if (modal) {
    // Trap Tab inside the active modal dialog and suspend all movement shortcuts behind it
    if (e.key === "Tab") {
      const focusables = getFocusable(modal);
      if (focusables.length) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    return;
  }

  const k = e.key.toLowerCase();
  const isButtonFocused = document.activeElement?.tagName === "BUTTON";
  if (["arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) {
    e.preventDefault();
  }
  if (k === " " && !isButtonFocused) {
    e.preventDefault();
  }
  keys.add(k);
}
function onKeyUp(e) { keys.delete(e.key.toLowerCase()); }
function onBlur() { keys.clear(); resetJoystick(); }
function onResize() { world.resize(); }
function onPageHide(e) { if (!e.persisted) teardown(); }

moveJoystick.addEventListener("pointerdown", onJoyDown);
moveJoystick.addEventListener("pointermove", onJoyMove);
moveJoystick.addEventListener("pointerup", onJoyUp);
moveJoystick.addEventListener("pointercancel", onJoyUp);

canvas.addEventListener("pointerdown", onCanvasDown);
canvas.addEventListener("pointermove", onCanvasMove);
canvas.addEventListener("pointerup", onCanvasUp);
canvas.addEventListener("pointercancel", onCanvasCancel);

window.addEventListener("keydown", onKeyDown);
window.addEventListener("keyup", onKeyUp);
window.addEventListener("blur", onBlur);
window.addEventListener("resize", onResize);
window.addEventListener("pagehide", onPageHide);

btnPrev.addEventListener("click", () => {
  if (state.nightIndex > 0) {
    audio.playClick();
    selectNight(state, state.nightIndex - 1);
    goRoom("kitchen", true);
    syncAllUI();
  }
});
btnNext.addEventListener("click", () => {
  if (state.nightIndex < NIGHTS.length - 1) {
    audio.playClick();
    selectNight(state, state.nightIndex + 1);
    goRoom("kitchen", true);
    syncAllUI();
  }
});

const openGallery = () => {
  rememberFocus();
  keys.clear();
  resetJoystick();
  audio.playClick();
  renderGallery();
  galleryOverlay.classList.remove("hidden");
  btnGalleryClose.focus();
};
const closeGallery = () => {
  galleryOverlay.classList.add("hidden");
  restoreFocus();
};
btnGallery.addEventListener("click", openGallery);
btnProgress.addEventListener("click", openGallery);
btnGalleryClose.addEventListener("click", closeGallery);
galleryOverlay.addEventListener("click", (e) => { if (e.target === galleryOverlay) closeGallery(); });

tabNights.addEventListener("click", () => { galleryTab = "nights"; renderGallery(); });
tabRooms.addEventListener("click", () => { galleryTab = "rooms"; renderGallery(); });
tabEndings.addEventListener("click", () => { galleryTab = "endings"; renderGallery(); });

btnPhoneClose.addEventListener("click", () => { state.phoneOpen = false; renderPhone(); renderHotbar(); });
btnPhoneSnap.addEventListener("click", openCameraMode);
btnShutter.addEventListener("click", snapPhoto);
btnLitterClose.addEventListener("click", closeLitterGame);
litterOverlay.addEventListener("click", (e) => { if (e.target === litterOverlay) closeLitterGame(); });

btnMicroSafe.addEventListener("click", () => {
  closeMicrowaveModal();
  setChore(state, "microwave", true);
  audio.playMeow();
  syncAllUI();
});
btnMicroFoil.addEventListener("click", () => {
  closeMicrowaveModal();
  showEnding(microwaveWithFoil(state));
});
microwaveModal.addEventListener("click", (e) => { if (e.target === microwaveModal) closeMicrowaveModal(); });

btnEndingRestart.addEventListener("click", () => {
  hideEnding();
  selectNight(state, state.nightIndex);
  goRoom("kitchen", true);
  syncAllUI();
});
btnEndingRevive.addEventListener("click", () => {
  hideEnding();
  reviveFromEnding(state);
  goRoom("kitchen", true);
  syncAllUI();
});
btnEndingLobby.addEventListener("click", () => {
  hideEnding();
  selectNight(state, 0);
  goRoom("kitchen", true);
  syncAllUI();
});

btnSound.addEventListener("click", () => {
  state.soundEnabled = !state.soundEnabled;
  audio.setEnabled(state.soundEnabled);
  if (state.soundEnabled) audio.playMeow();
  syncAllUI();
});

const closeResetModal = () => {
  resetModal.classList.add("hidden");
  restoreFocus();
};
btnReset.addEventListener("click", () => {
  rememberFocus();
  keys.clear();
  resetJoystick();
  resetModal.classList.remove("hidden");
  btnResetNo.focus();
});
btnResetNo.addEventListener("click", closeResetModal);
resetModal.addEventListener("click", (e) => { if (e.target === resetModal) closeResetModal(); });
btnResetYes.addEventListener("click", () => {
  hideEnding();
  state = createInitialState();
  audio.setEnabled(state.soundEnabled);
  goRoom("kitchen", true);
  closeResetModal();
  audio.playClick();
  syncAllUI();
});

let lastFrameTime = 0;
function animate(time) {
  if (world.disposed) return;
  const dt = lastFrameTime ? Math.min(0.06, Math.max(0.001, (time - lastFrameTime) / 1000)) : 0.016;
  lastFrameTime = time;

  if (!isBlockingModalOpen()) {
    const spd = dt * 5.6;
    let fwd = 0;
    let strafe = 0;
    if (keys.has("w") || keys.has("arrowup")) fwd += 1;
    if (keys.has("s") || keys.has("arrowdown")) fwd -= 1;
    if (keys.has("a") || keys.has("arrowleft")) strafe -= 1;
    if (keys.has("d") || keys.has("arrowright")) strafe += 1;
    if (Math.abs(joy.x) > 0.08 || Math.abs(joy.y) > 0.08) {
      fwd += -joy.y;
      strafe += joy.x;
    }
    if (fwd !== 0 || strafe !== 0) {
      const mag = Math.hypot(fwd, strafe);
      const scale = mag > 1 ? 1 / mag : 1;
      world.moveLocal(fwd * scale * spd, strafe * scale * spd);
      state.currentRoom = world.detectRoomFromPos();
    }
  }

  world.syncState(state, time, dt);
  if (!world.disposed) {
    rafId = requestAnimationFrame(animate);
  }
}

function teardown() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  clearTimeout(toastTimer);
  moveJoystick.removeEventListener("pointerdown", onJoyDown);
  moveJoystick.removeEventListener("pointermove", onJoyMove);
  moveJoystick.removeEventListener("pointerup", onJoyUp);
  moveJoystick.removeEventListener("pointercancel", onJoyUp);
  canvas.removeEventListener("pointerdown", onCanvasDown);
  canvas.removeEventListener("pointermove", onCanvasMove);
  canvas.removeEventListener("pointerup", onCanvasUp);
  canvas.removeEventListener("pointercancel", onCanvasCancel);
  window.removeEventListener("keydown", onKeyDown);
  window.removeEventListener("keyup", onKeyUp);
  window.removeEventListener("blur", onBlur);
  window.removeEventListener("resize", onResize);
  window.removeEventListener("pagehide", onPageHide);
  world.dispose();
}

window.__GAME__ = {
  isReady: () => world.renderCount > 0 && !world.disposed,
  getState: () => state,
  getCameraPose: () => world.getCameraPose(),
  getMemoryInfo: () => world.getMemoryInfo(),
  raycastCenter: () => world.raycastInteract(0, 0),
  isCatInView: () => world.isCatInView(),
  goRoom: (id) => goRoom(id, true),
  selectNight: (idx) => {
    selectNight(state, idx);
    goRoom("kitchen", true);
    syncAllUI();
  },
  openPhone: (open = true) => {
    state.phoneOpen = open;
    renderPhone();
    renderHotbar();
  },
  openLitter: () => openLitterGame(),
  openMicrowave: () => openMicrowaveModal(),
  triggerEnding: (id) => showEnding(triggerEnding(state, id)),
  hideEnding: () => hideEnding(),
  completeNight: () => {
    completeCurrentNightChores(state);
    syncAllUI();
  },
  dispose: () => teardown(),
};

initHotbar();
syncAllUI();
rafId = requestAnimationFrame(animate);
