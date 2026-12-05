/**
 * js/app/lazy-modules.js — Tải trễ (dynamic import) các module lớn, chỉ khi mở tính năng tương ứng.
 */
import { CURRENT_BUILD } from '../storage.js?v=20261205_338';

// Dynamic loaders cho các module đồ sộ (chỉ tải khi mở tính năng tương ứng)
export async function getAdminManager() {
  if (window.AdminManager) return window.AdminManager;
  const mod = await import(`../admin-manager.js?v=${CURRENT_BUILD}`);
  window.AdminManager = mod.AdminManager;
  return mod.AdminManager;
}

export async function getInteractiveVideo() {
  if (window.InteractiveVideo) return window.InteractiveVideo;
  const mod = await import(`../interactive-video.js?v=${CURRENT_BUILD}`);
  window.InteractiveVideo = mod.InteractiveVideo;
  return mod.InteractiveVideo;
}

export async function getLiveVideo() {
  if (window.LiveVideo) return window.LiveVideo;
  const mod = await import(`../live-video.js?v=${CURRENT_BUILD}`);
  window.LiveVideo = mod.LiveVideo;
  return mod.LiveVideo;
}

export async function getArena() {
  if (window.Arena) return window.Arena;
  const mod = await import(`../arena.js?v=${CURRENT_BUILD}`);
  window.Arena = mod.default || mod.Arena;
  return window.Arena;
}

export async function getRandomPicker() {
  if (window.RandomPicker) return window.RandomPicker;
  const mod = await import(`../random-picker.js?v=${CURRENT_BUILD}`);
  window.RandomPicker = mod.default || mod.RandomPicker;
  return window.RandomPicker;
}
