import type { ArtId } from "./types";

// Hình minh hoạ dựng sẵn, vẽ bằng SVG nên sắc nét ở mọi độ phân giải và không phải
// kèm file ảnh. Mọi vị trí đều tính bằng công thức: lần nào vẽ cũng ra đúng một hình.

/** Khung vẽ gốc; mọi toạ độ của cảnh (hình và chữ) tính theo khung này. */
export const VIEW = {
  landscape: { height: 540, width: 960 },
  portrait: { height: 960, width: 540 },
};

export const ART_IDS: ArtId[] = [
  "hills",
  "vapor",
  "clouds",
  "rain",
  "sunset",
  "plain",
];

interface Palette {
  deep: string;
  mist: string;
  sky: string;
  sun: string;
  water: string;
}

const PALETTES: Record<ArtId, Palette> = {
  clouds: {
    deep: "#465bac",
    mist: "#ffe2d3",
    sky: "#b1bcf8",
    sun: "#ffc384",
    water: "#72c5e6",
  },
  hills: {
    deep: "#1169a2",
    mist: "#fffbd7",
    sky: "#8edbef",
    sun: "#ffbb42",
    water: "#58c6d0",
  },
  plain: {
    deep: "#f8ad65",
    mist: "#ffffff",
    sky: "#efe7d2",
    sun: "#ffffff",
    water: "#feebaa",
  },
  rain: {
    deep: "#315284",
    mist: "#d3e7f0",
    sky: "#83add9",
    sun: "#f9e6bd",
    water: "#6aaad0",
  },
  sunset: {
    deep: "#126e88",
    mist: "#fff2bb",
    sky: "#f9b591",
    sun: "#fff5ac",
    water: "#7acab2",
  },
  vapor: {
    deep: "#087ba3",
    mist: "#fffbd4",
    sky: "#9de4f6",
    sun: "#ffbd36",
    water: "#59d6d0",
  },
};

const repeat = (count: number, draw: (index: number) => string) =>
  Array.from({ length: count }, (_, index) => draw(index)).join("");
const path = (d: string, fill: string) => `<path d="${d}" fill="${fill}"/>`;
const gradient = (id: string, from: string, to: string) =>
  `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`;
const cloud = (x: number, y: number, scale: number, fill = "#fff") =>
  `<g transform="translate(${x} ${y}) scale(${scale})">${path("M0 0 Q-7 -16 20 -20 Q29 -46 58 -36 C64 -95 144 -100 156 -49 Q198 -61 207 -23 Q234 -23 239 0Z", fill)}${path("M-22 6H131L0 10ZM125 11H267L232 15Z", fill)}</g>`;
const tree = (x: number, y: number, scale: number, fill: string) =>
  `<g transform="translate(${x} ${y}) scale(${scale})">${path("M-3 0V-15H-29L-13 -43H-22L-9 -68H-16L0 -108L16 -68H9L23 -43H14L29 -15H3V0Z", fill)}</g>`;
const forest = (
  x: number,
  y: number,
  count: number,
  step: number,
  slope: number,
  fill: string
) =>
  repeat(count, (i) =>
    tree(
      x + step * i,
      y + slope * i,
      0.28 + Math.abs(Math.sin(i * 27.3)) * 0.43,
      fill
    )
  );

function arrows(): string {
  const line = "M0 148C-37 99 34 92 4 41L0 6M-24 33L0 5L25 27";
  return repeat(
    3,
    (i) =>
      `<g transform="translate(${349 + i * 121} ${i === 1 ? 236 : 267})" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="${line}" stroke="#237b8d" stroke-opacity=".24" stroke-width="14"/><path d="${line}"/><ellipse cy="158" rx="41" ry="6" stroke-width="3" opacity=".65"/></g>`
  );
}

function skyClouds(art: ArtId, portrait: boolean): string {
  const high =
    cloud(845, 110, 0.92) +
    (portrait ? cloud(258, 155, 0.76) : cloud(507, 188, 0.52)) +
    cloud(-80, 234, 0.86) +
    cloud(630, 212, 0.29);
  if (art !== "clouds" && art !== "rain") {
    return high;
  }
  const [front, back] =
    art === "rain" ? ["#dae7f3", "#9cb6cf"] : ["#fff", "#e3edff"];
  return (
    high +
    cloud(portrait ? 360 : 521, 174, 1.7, front) +
    cloud(portrait ? 259 : 437, 190, 1.1, back)
  );
}

function shore(): string {
  return repeat(
    2,
    (side) =>
      `<g transform="${side ? "translate(960 0) scale(-1 1)" : ""}">${repeat(
        25,
        (i) =>
          `<ellipse cx="${i * 12}" cy="${442 + i * 4 + Math.sin(i) * 14}" rx="${24 + (i % 4) * 4}" ry="28" fill="${["#58b262", "#9ccb52", "#18906c", "#379b57"][i % 4]}"/>`
      )}${path("M0 418Q56 447 64 490Q68 393 125 372Q140 433 104 486Q158 407 197 436L139 500Q242 459 312 552H0Z", "#074b4a")}${repeat(
        8,
        (i) =>
          `<path d="M${136 + i * 22} 546q-22 -${25 + i * 5} ${i * 8} -${70 - i * 6}q20 44 0 85" fill="${i % 2 ? "#108675" : "#0c6359"}"/>`
      )}${repeat(
        9,
        (i) =>
          `<circle cx="${22 + i * 29}" cy="${475 + i * 4 + Math.cos(i * 5) * 27}" r="${4 + (i % 3)}" fill="#ffcc59"/>`
      )}</g>`
  );
}

function landscape(art: ArtId, portrait: boolean, sun: string): string {
  const sunX = portrait ? 568 : 747;
  return `<g transform="${portrait ? "translate(-352 253) scale(1.32)" : ""}">
<g transform="translate(${sunX} 122)"><circle r="118" fill="#fff" opacity=".18"/><circle r="91" fill="#fff" opacity=".29"/>${repeat(16, (i) => `<path d="M0 -70v-10" stroke="#fff9cf" stroke-width="6" stroke-linecap="round" transform="rotate(${i * 22.5})"/>`)}<circle r="58" fill="${sun}"/><circle cx="-18" cy="-26" r="14" fill="#fff" opacity=".18"/></g>
${skyClouds(art, portrait)}
<g transform="${portrait ? "translate(-150 -35)" : "translate(0 -58)"}" fill="none" stroke="#216175" stroke-width="3.2" stroke-linecap="round"><path d="M538 96q10 -4 17 5q3 -12 15 -13M577 114q8 -3 12 5q2 -10 13 -10M498 114q8 -3 12 4q2 -9 10 -11"/></g>
${path("M0 250L110 218L276 305L400 265L485 299L670 226L702 241L853 160L960 232V350H0Z", "#9edbd7")}
${path("M404 330L629 211L671 236L797 154L921 247L960 200V351Z", "#59b3be")}
${path("M797 154L793 190L764 202L725 254L623 297L671 236Z", "#8cd9d6")}
${path("M716 207L797 154L864 205L816 188L800 201L781 187L760 201L753 193Z", "#effff8")}
${path("M-20 201L115 267L198 240L314 293L535 341H0Z", "#50aebe")}
${path("M0 253Q84 228 219 278T455 331H0Z", "#6ec99e")}
${path("M572 316Q671 244 765 248T960 193V335L562 343Z", "#308c96")}
${path("M555 338Q720 241 960 257V342Z", "#89c86d")}
${portrait ? tree(275, 336, 1.2, "#167670") + tree(297, 336, 0.83, "#0b6662") + tree(660, 336, 1.5, "#0b6662") + tree(630, 336, 0.86, "#075357") : ""}
${forest(718, 309, 18, 15, -2.3, "#197770")}${forest(0, 284, 18, 16, 3, "#167a77")}
${path("M0 272Q165 294 209 313L401 341H0ZM584 341Q841 259 960 276V345Z", "#0e6567")}
${path("M0 336H960V620H0Z", "url(#lake)")}
${path("M0 334L385 336L176 341L287 345L0 352ZM960 334L596 336L776 343L722 347L960 365Z", "#319ead")}
${repeat(57, (i) => `<rect x="${(i * 179) % 950}" y="${342 + ((i * 67) % 198)}" width="${13 + ((i * 29) % 66)}" height="${1 + (i % 3)}" rx="2" fill="#c9fff0" opacity="${0.12 + (i % 4) * 0.09}"/>`)}
${repeat(13, (i) => `<ellipse cx="${sunX + Math.sin(i * 3) * 25}" cy="${340 + i * 6}" rx="${64 - i * 4}" ry="1.8" fill="#fff8bb" opacity=".65"/>`)}
${path("M0 337Q112 310 233 348L281 363L167 370L0 369Z", "#53a85f")}
${path("M697 366Q803 305 960 303V389L687 378L658 373Z", "#a1d464")}
${forest(812, 359, 7, 23, -3, "#0b6360")}${tree(858, 367, 1.25, "#075357")}${tree(898, 372, 1.58, "#064b52")}${tree(75, 360, 1.15, "#07575a")}${tree(124, 360, 1.43, "#0a6563")}${tree(166, 365, 0.98, "#084c52")}
${path("M0 350Q101 338 204 364L133 370L188 383L0 398ZM770 374L818 365L960 352V408L726 390L755 381Z", "#094e50")}
${art === "vapor" ? arrows() : ""}
${art === "rain" ? repeat(73, (i) => `<path d="M${300 + ((i * 59) % 580)} ${206 + ((i * 41) % 223)}l-7 15" stroke="#e8f6ff" stroke-width="3.6" stroke-linecap="round"/>`) : ""}
${path("M0 391Q170 416 236 490L370 557H0ZM960 402Q827 417 768 483L645 555H960Z", "#0d756b")}
${shore()}
</g>`;
}

/** SVG của hình minh hoạ, không có chữ. */
export function artworkSvg(art: ArtId, portrait: boolean): string {
  const { width, height } = portrait ? VIEW.portrait : VIEW.landscape;
  const colors = PALETTES[art];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs>${gradient("sky", colors.sky, colors.mist)}${gradient("lake", colors.water, colors.deep)}</defs><rect width="100%" height="100%" fill="url(#sky)"/>${art === "plain" ? "" : landscape(art, portrait, colors.sun)}</svg>`;
}
