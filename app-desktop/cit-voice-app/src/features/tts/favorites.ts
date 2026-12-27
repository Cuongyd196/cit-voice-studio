import type { VoiceOption } from "./types";

// Giọng yêu thích lưu theo mã giọng trong ui-prefs.json. Giọng của mô hình khác (không có
// trong danh sách hiện tại) vẫn được giữ, đổi lại mô hình đó thì hiện lại.

export function toggleFavorite(ids: string[], voiceId: string): string[] {
  return ids.includes(voiceId)
    ? ids.filter((id) => id !== voiceId)
    : [...ids, voiceId];
}

/** Gắn cờ `favorite`, giữ nguyên thứ tự: vài tab lấy giọng đầu danh sách làm mặc định. */
export function markFavorites(
  voices: VoiceOption[],
  ids: string[]
): VoiceOption[] {
  if (ids.length === 0) {
    return voices;
  }
  const set = new Set(ids);
  return voices.map((v) => (set.has(v.id) ? { ...v, favorite: true } : v));
}

/** Đưa giọng yêu thích lên đầu, trong mỗi nhóm giữ thứ tự gốc. */
export function favoritesFirst(
  voices: VoiceOption[],
  ids: string[]
): VoiceOption[] {
  const set = new Set(ids);
  return [
    ...voices.filter((v) => set.has(v.id)),
    ...voices.filter((v) => !set.has(v.id)),
  ];
}
