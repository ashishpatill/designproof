import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodePng } from "../dist/index.js";

const WIDTH = 240;
const HEIGHT = 180;

function hexToRgb(hex) {
  const value = hex.replace("#", "");
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
}

function blank() {
  const data = new Uint8Array(WIDTH * HEIGHT * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255;
    data[i + 1] = 255;
    data[i + 2] = 255;
    data[i + 3] = 255;
  }
  return { width: WIDTH, height: HEIGHT, data };
}

function fillRect(image, box, hex) {
  const [r, g, b] = hexToRgb(hex);
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(image.width, Math.ceil(box.x + box.width));
  const y1 = Math.min(image.height, Math.ceil(box.y + box.height));
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const offset = (y * image.width + x) * 4;
      image.data[offset] = r;
      image.data[offset + 1] = g;
      image.data[offset + 2] = b;
      image.data[offset + 3] = 255;
    }
  }
}

function render(regions, colors) {
  const image = blank();
  for (const region of regions) fillRect(image, region, colors[region.id]);
  return encodePng(image);
}

const goalRegions = [
  { id: "header", x: 16, y: 12, width: 208, height: 28 },
  { id: "card-a", x: 16, y: 56, width: 96, height: 64 },
  { id: "card-b", x: 128, y: 56, width: 96, height: 64 },
  { id: "footer", x: 16, y: 136, width: 208, height: 28 },
];
const goalColors = {
  header: "#1e293b",
  "card-a": "#2f6fed",
  "card-b": "#1f8a4c",
  footer: "#e2e8f0",
};

const computed = (overrides = {}) => ({
  header: { backgroundColor: "#1e293b", color: "#ffffff", paddingTop: "12px", paddingLeft: "16px" },
  "card-a": { backgroundColor: "#2f6fed", color: "#ffffff", paddingTop: "16px", paddingLeft: "16px", ...overrides["card-a"] },
  "card-b": { backgroundColor: "#1f8a4c", color: "#ffffff", paddingTop: "16px", paddingLeft: "16px", ...overrides["card-b"] },
  footer: { backgroundColor: "#e2e8f0", color: "#1e293b", paddingTop: "8px", paddingLeft: "16px" },
});

function writeCase(name, liveRegions, liveColors, computedCss, extra = {}) {
  const dir = join("fixtures/v2", name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "goal.png"), render(goalRegions, goalColors));
  writeFileSync(join(dir, "live.png"), render(liveRegions, liveColors));
  writeFileSync(join(dir, "computed.json"), `${JSON.stringify(computedCss, null, 2)}\n`);
  writeFileSync(
    join(dir, "regions.json"),
    `${JSON.stringify({ goal: goalRegions, live: liveRegions, ...extra }, null, 2)}\n`,
  );
  console.log(`wrote ${dir}`);
}

// Exact control: identical geometry and colour.
writeCase("parity-exact", goalRegions, goalColors, computed());

// Colour mismatch: two cards recoloured in live.
writeCase(
  "parity-color",
  goalRegions,
  { ...goalColors, "card-a": "#d64545", "card-b": "#8a3ffc" },
  computed({ "card-a": { backgroundColor: "#d64545" }, "card-b": { backgroundColor: "#8a3ffc" } }),
);

// Spacing mismatch: card-a shifted down 12px, card-b shifted right 12px.
const spacingLiveRegions = goalRegions.map((region) => {
  if (region.id === "card-a") return { ...region, y: region.y + 12 };
  if (region.id === "card-b") return { ...region, x: region.x + 12 };
  return region;
});
writeCase(
  "parity-spacing",
  spacingLiveRegions,
  goalColors,
  computed({
    "card-a": { marginTop: "12px" },
    "card-b": { marginLeft: "12px" },
  }),
);
