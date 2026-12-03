/**
 * TinHocHub - Arena: Đấu Trường Game Trí Tuệ (Blooket & Wayground Style + LMS Chỉnh Chu)
 * Kiến trúc Pluggable Game Modes over Decoupled Question Sets:
 * Tách biệt hoàn toàn ngân hàng câu hỏi giáo dục khỏi lớp cơ chế gamification.
 * Hỗ trợ các GameModeHandler: Resource Quest (Đào Vàng), Speed Race (Đua Top), Boss Raid (Săn Boss), Classic Kahoot.
 */

import { ArenaState } from './arena/state.js?v=20261203_337';
import { ArenaAudio } from './arena/audio.js?v=20261203_337';
import { ArenaMainView } from './arena/main-view.js?v=20261203_337';
import { ArenaSolo } from './arena/solo.js?v=20261203_337';
import { ArenaCreateModal } from './arena/create-modal.js?v=20261203_337';
import { ArenaHost } from './arena/host.js?v=20261203_337';
import { ArenaHostGameplay } from './arena/host-gameplay.js?v=20261203_337';
import { ArenaHostResults } from './arena/host-results.js?v=20261203_337';
import { ArenaPodium } from './arena/podium.js?v=20261203_337';
import { ArenaExport } from './arena/export.js?v=20261203_337';
import { ArenaPlayer } from './arena/player.js?v=20261203_337';
import { ArenaSync } from './arena/sync.js?v=20261203_337';
import { setArena } from './arena/self.js?v=20261203_337';

// Mã thực tế nằm trong js/arena/*.js; file này ghép các phần theo đúng thứ tự cũ.
const Arena = Object.assign(
  {},
  ArenaState,
  ArenaAudio,
  ArenaMainView,
  ArenaSolo,
  ArenaCreateModal,
  ArenaHost,
  ArenaHostGameplay,
  ArenaHostResults,
  ArenaPodium,
  ArenaExport,
  ArenaPlayer,
  ArenaSync
);
setArena(Arena);

if (typeof window !== "undefined") window.Arena = Arena;
export { Arena };
export default Arena;
