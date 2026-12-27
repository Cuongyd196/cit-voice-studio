import { t } from "@/i18n";
import type { VoiceOption } from "./types";

// Mo ta tu /voices co dang "Nam · Bac · Phong cach tin tuc · 48 kHz". Doc thang
// ra "Nam · Nam" (gioi tinh · vung) de gay nham, nen tach lai thanh
// "Nam, miền Bắc · Tin tức" cho o chon (<select> chi hien duoc chu thuan).

// Phan thu 3 la phong cach, ghi theo hai kieu: "Phong cách tin tức" hoac
// "Giọng đọc tự nhiên" (Ngoc Huyen, Adam).
const STYLE_PREFIX = /^(phong cách|giọng đọc)\s+/i;
const KHZ = /\bkHz\b/i;

export function voiceStyle(v: VoiceOption): string {
  const parts = (v.description ?? "").split("·").map((p) => p.trim());
  const part = parts.length >= 3 ? parts[2] : "";
  if (!part || KHZ.test(part)) {
    return "";
  }
  const style = part.replace(STYLE_PREFIX, "");
  return t(style.charAt(0).toUpperCase() + style.slice(1));
}

/** "Nam, miền Bắc · Tin tức" - rỗng khi không có thông tin. */
export function voiceDetail(v: VoiceOption): string {
  if (v.isCloned) {
    return t("Giọng nhân bản");
  }
  const who: string[] = [];
  if (v.gender === "male") {
    who.push(t("Nam"));
  } else if (v.gender === "female") {
    who.push(t("Nữ"));
  }
  if (v.region === "North") {
    who.push(t("miền Bắc"));
  } else if (v.region === "South") {
    who.push(t("miền Nam"));
  } else if (v.region === "Central") {
    who.push(t("miền Trung"));
  }
  const style = voiceStyle(v);
  return [who.join(", "), style].filter(Boolean).join(" · ");
}

export function voiceOptionLabel(v: VoiceOption): string {
  const detail = voiceDetail(v);
  return detail ? `${v.name} - ${detail}` : v.name;
}

export interface VoiceGroup {
  label: string;
  voices: VoiceOption[];
}

/** Nhom cho <optgroup>: Yêu thích, Nữ, Nam, nhân bản, khác - bỏ nhóm rỗng, giữ thứ tự gốc trong nhóm. */
export function groupVoices(voices: VoiceOption[]): VoiceGroup[] {
  // Mỗi giọng chỉ nằm một nhóm: <select> không cho hai mục trùng giá trị.
  const favorites: VoiceGroup = { label: t("Giọng yêu thích"), voices: [] };
  const groups: VoiceGroup[] = [
    { label: t("Giọng nữ"), voices: [] },
    { label: t("Giọng nam"), voices: [] },
    { label: t("Giọng nhân bản"), voices: [] },
    { label: t("Khác"), voices: [] },
  ];
  for (const v of voices) {
    if (v.favorite) {
      favorites.voices.push(v);
    } else if (v.isCloned) {
      groups[2].voices.push(v);
    } else if (v.gender === "female") {
      groups[0].voices.push(v);
    } else if (v.gender === "male") {
      groups[1].voices.push(v);
    } else {
      groups[3].voices.push(v);
    }
  }
  return [favorites, ...groups].filter((g) => g.voices.length > 0);
}
