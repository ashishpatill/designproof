import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import {
  NativeLaneReport,
  type GrammarId,
  type NativePlatform,
} from "@designproof/schema";
import { canonicalJson, sha256Hex } from "@designproof/memory";
import type { GrammarBundle } from "@designproof/contract";

/**
 * Native / app platform lanes.
 *
 * React Native/Expo comes first; Flutter, SwiftUI and Jetpack Compose follow.
 * Every lane consumes the SAME compiled contract bundle as web: `tokenBindings`
 * must equal the web bundle's `cssVariables` exactly, and `enforceSameContract`
 * fails on any divergence. Platform packs encode HIG / Liquid Glass, Material 3
 * Expressive, Flutter Material 3 guidance.
 *
 * HONESTY: on Linux (herdr-server) we emit contract-locked theme bindings +
 * platform packs and verify them with fixture snapshot tests. We do NOT fake
 * iOS/Android simulator runs; capability detection reports what is missing.
 */

export const PLATFORM_PACKS: Record<NativePlatform, { label: string; guidance: string[] }> = {
  "react-native": {
    label: "React Native / Expo (first native lane)",
    guidance: [
      "Consume contract bindings through one ThemeProvider (`theme.cssVariables`); never re-type hex or spacing values.",
      "Respect iOS HIG and Android Material 3 navigation conventions; use platform-native back behaviour.",
      "Safe areas on all edges; touch targets >= 44pt iOS / 48dp Android.",
      "Motion uses contract duration tokens and honours reduced-motion (accessibilityReduceMotion / scale 0).",
      "Expo Router screens map 1:1 to named routes in the requirement graph; themed via `cssVariables`.",
    ],
  },
  flutter: {
    label: "Flutter (Material 3 Expressive)",
    guidance: [
      "Build ThemeData.colorScheme from the contract bindings; dynamic colour is seeded only from contract tokens.",
      "Material 3 Expressive shapes and type scale; no hand-picked colours outside the theme.",
      "Motion durations read from contract bindings; respect MediaQuery.disableAnimations.",
    ],
  },
  swiftui: {
    label: "SwiftUI (iOS HIG + Liquid Glass, macOS-only lane)",
    guidance: [
      "Use NavigationStack with HIG navigation patterns and Dynamic Type mapped to contract font tokens.",
      "Liquid Glass materials are permitted only for floating chrome; verify text contrast >= 4.5 against the glass surface.",
      "Safe-area insets and >= 44pt hit targets are mandatory.",
      "NOTE: the simulator/snapshot execution lane requires macOS + Xcode; on Linux only the theme + platform pack is produced and snapshot-tested.",
    ],
  },
  "jetpack-compose": {
    label: "Jetpack Compose (Material 3 Expressive)",
    guidance: [
      "Build MaterialTheme colorScheme/shapes/typography from the contract bindings only.",
      "Material 3 Expressive tonal elevation; 48dp touch targets; edge-to-edge with contrast protection.",
      "Instrumentation screenshots require Android SDK + emulator; without them only theme bindings are snapshot-tested.",
    ],
  },
};

export interface HostTools {
  node?: boolean;
  npm?: boolean;
  pnpm?: boolean;
  expo?: boolean;
  flutter?: boolean;
  xcodebuild?: boolean;
  simctl?: boolean;
  gradle?: boolean;
  adb?: boolean;
  androidSdk?: boolean;
}

export interface NativeCapability {
  available: boolean;
  reason: string;
  hostPlatform: string;
}

function hasBinary(bin: string): boolean {
  try {
    return spawnSync("which", [bin], { stdio: "ignore" }).status === 0;
  } catch {
    return false;
  }
}

/** Probe host binaries; deterministic when `overrides` is passed (tests). */
export function probeHostTools(overrides: HostTools = {}): HostTools {
  const androidSdk =
    Boolean(process.env.ANDROID_HOME && existsSync(process.env.ANDROID_HOME)) ||
    Boolean(process.env.ANDROID_SDK_ROOT && existsSync(process.env.ANDROID_SDK_ROOT));
  return {
    node: true,
    npm: hasBinary("npm"),
    pnpm: hasBinary("pnpm"),
    expo: hasBinary("expo"),
    flutter: hasBinary("flutter"),
    xcodebuild: hasBinary("xcodebuild"),
    simctl: hasBinary("simctl"),
    gradle: hasBinary("gradle"),
    adb: hasBinary("adb"),
    androidSdk,
    ...overrides,
  };
}

export function detectNativeCapability(
  platform: NativePlatform,
  tools: HostTools,
  hostPlatform: string = process.platform,
): NativeCapability {
  const darwin = hostPlatform === "darwin";
  if (platform === "react-native") {
    const available = Boolean(tools.node);
    return {
      available,
      reason: available
        ? tools.expo
          ? "Node + Expo CLI present; JS lane can render, device/simulator capture depends on an attached emulator."
          : "Node present; Expo CLI not detected — theme bindings + fixture snapshot lane only (no device run)."
        : "Node is required for the React Native/Expo lane.",
      hostPlatform,
    };
  }
  if (platform === "flutter") {
    const available = Boolean(tools.flutter);
    return {
      available,
      reason: available ? "Flutter SDK present; widget test lane available." : "Flutter SDK not found on this host.",
      hostPlatform,
    };
  }
  if (platform === "swiftui") {
    const available = darwin && Boolean(tools.xcodebuild);
    return {
      available,
      reason: available
        ? "macOS + Xcode present; SwiftUI simulator lane can execute."
        : darwin
          ? "macOS host without xcodebuild: SwiftUI simulator lane unavailable."
          : "SwiftUI requires macOS + Xcode simulator; this host is " + hostPlatform + " (macOS-only lane, not executed here).",
      hostPlatform,
    };
  }
  const available = Boolean(tools.gradle && tools.androidSdk);
  return {
    available,
    reason: available
      ? "Gradle + Android SDK present; Compose instrumentation lane available."
      : `Jetpack Compose instrumentation requires Gradle + Android SDK (gradle=${Boolean(tools.gradle)}, androidSdk=${Boolean(tools.androidSdk)}) on ${hostPlatform}.`,
    hostPlatform,
  };
}

function laneCanExecute(platform: NativePlatform, tools: HostTools, hostPlatform: string): boolean {
  const darwin = hostPlatform === "darwin";
  switch (platform) {
    case "react-native":
      return Boolean(tools.node && tools.expo);
    case "flutter":
      return Boolean(tools.flutter);
    case "swiftui":
      return darwin && Boolean(tools.xcodebuild && tools.simctl);
    case "jetpack-compose":
      return Boolean(tools.gradle && tools.androidSdk && tools.adb);
    default:
      return false;
  }
}

function groupTokens(bindings: Record<string, string>): {
  colors: Record<string, string>;
  spacing: Record<string, string>;
  radius: Record<string, string>;
  fonts: Record<string, string>;
  motion: Record<string, string>;
  misc: Record<string, string>;
} {
  const groups = {
    colors: {} as Record<string, string>,
    spacing: {} as Record<string, string>,
    radius: {} as Record<string, string>,
    fonts: {} as Record<string, string>,
    motion: {} as Record<string, string>,
    misc: {} as Record<string, string>,
  };
  for (const [key, value] of Object.entries(bindings)) {
    const bare = key.replace(/^--/, "");
    if (/color|colour|ink|surface|paper|accent|bg|background|border|shadow.*color/i.test(bare)) groups.colors[bare] = value;
    else if (/space|spacing|gap|padding|margin/i.test(bare)) groups.spacing[bare] = value;
    else if (/radius|rounding/i.test(bare)) groups.radius[bare] = value;
    else if (/font|type|family|tracking|leading|weight/i.test(bare)) groups.fonts[bare] = value;
    else if (/motion|duration|ease|easing|transition|elevation/i.test(bare)) groups.motion[bare] = value;
    else groups.misc[bare] = value;
  }
  return groups;
}

function renderTheme(platform: NativePlatform, bindings: Record<string, string>, contractHash: string): { path: string; content: string } {
  const sorted = Object.fromEntries(Object.entries(bindings).sort(([a], [b]) => (a < b ? -1 : 1)));
  const groups = groupTokens(sorted);
  if (platform === "react-native") {
    const j = (value: unknown) => JSON.stringify(value, null, 2);
    const content = `// Generated from DesignProof contract ${contractHash}. Do not edit by hand.\n// Same token bindings as the web bundle; enforced by enforceSameContract().\n\nexport const cssVariables = ${j(sorted)} as const;\n\nexport const colors = ${j(groups.colors)} as const;\nexport const spacing = ${j(groups.spacing)} as const;\nexport const radius = ${j(groups.radius)} as const;\nexport const fonts = ${j(groups.fonts)} as const;\nexport const motion = ${j(groups.motion)} as const;\n\nexport const theme = { cssVariables, colors, spacing, radius, fonts, motion } as const;\nexport type Theme = typeof theme;\n`;
    return { path: "native/react-native/theme.ts", content };
  }
  const entries = Object.entries(sorted)
    .map(([k, v]) => `  '${k}': '${v.replace(/'/g, "\\'")}',`)
    .join("\n");
  if (platform === "flutter") {
    const content = `// Generated from DesignProof contract ${contractHash}. Do not edit by hand.\n// Same token bindings as the web bundle (Flutter Material 3 Expressive lane).\n\nconst Map<String, String> cssVariables = <String, String>{\n${entries}\n};\n\nconst String dpContractHash = '${contractHash}';\n`;
    return { path: "native/flutter/theme.dart", content };
  }
  if (platform === "swiftui") {
    const swiftEntries = Object.entries(sorted)
      .map(([k, v]) => `        "${k}": "${v.replace(/"/g, '\\"')}",`)
      .join("\n");
    const content = `// Generated from DesignProof contract ${contractHash}. Do not edit by hand.\n// Same token bindings as the web bundle (SwiftUI iOS HIG + Liquid Glass lane).\n\nimport SwiftUI\n\npublic enum DPTheme {\n    public static let contractHash = "${contractHash}"\n    public static let cssVariables: [String: String] = [\n${swiftEntries}\n    ]\n}\n`;
    return { path: "native/swiftui/Theme.swift", content };
  }
  const ktEntries = Object.entries(sorted)
    .map(([k, v]) => `        "${k}" to "${v.replace(/"/g, '\\"')}",`)
    .join("\n");
  const content = `// Generated from DesignProof contract ${contractHash}. Do not edit by hand.\n// Same token bindings as the web bundle (Jetpack Compose Material 3 Expressive lane).\n\npackage site.designproof.native\n\nobject DPTheme {\n    const val contractHash = "${contractHash}"\n    val cssVariables: Map<String, String> = mapOf(\n${ktEntries}\n    )\n}\n`;
  return { path: "native/jetpack-compose/Theme.kt", content };
}

export interface RenderNativeLaneOptions {
  platform: NativePlatform;
  bundle: GrammarBundle;
  tools?: HostTools;
  hostPlatform?: string;
}

/**
 * Render a contract-locked native lane report from the SAME GrammarBundle the
 * web lane uses. No native visual execution is claimed unless the host can run it.
 */
export function renderNativeLane(options: RenderNativeLaneOptions): NativeLaneReport {
  const hostPlatform = options.hostPlatform ?? process.platform;
  const tools = options.tools ?? probeHostTools();
  const bindings: Record<string, string> = { ...options.bundle.cssVariables };
  const capability = detectNativeCapability(options.platform, tools, hostPlatform);
  const themeFile = renderTheme(options.platform, bindings, options.bundle.contractHash);
  const pack = PLATFORM_PACKS[options.platform]!;
  const packContent = `# ${pack.label}\n\nContract: \`${options.bundle.contractHash}\` (grammar \`${options.bundle.grammar}\`).\n\n${pack.guidance.map((g) => `- ${g}`).join("\n")}\n`;
  const files = [
    { path: themeFile.path, content: themeFile.content, sha256: sha256Hex(themeFile.content) },
    { path: `native/${options.platform}/platform-pack.md`, content: packContent, sha256: sha256Hex(packContent) },
  ];
  const executable = laneCanExecute(options.platform, tools, hostPlatform);
  const limitations: string[] = [
    "v1 emits contract-locked theme bindings and a platform pack only; no native component code is generated.",
  ];
  if (!executable) {
    if (options.platform === "swiftui") {
      limitations.push(
        hostPlatform !== "darwin"
          ? `macOS-only lane: simulated on ${hostPlatform}? No — SwiftUI simulator cannot run on ${hostPlatform}; verified by schema/snapshot tests only.`
          : "Xcode/simctl not available: SwiftUI simulator lane not executed.",
      );
    } else if (options.platform === "jetpack-compose") {
      limitations.push("Android instrumentation (screenshots) requires Gradle + Android SDK + emulator; not executed on this host.");
    } else if (options.platform === "flutter") {
      limitations.push("Flutter SDK not detected; Flutter widget/golden tests not executed on this host.");
    } else {
      limitations.push("React Native device/simulator capture not executed on this host; bindings verified by fixture snapshot tests.");
    }
  }
  return NativeLaneReport.parse({
    schemaVersion: 1,
    platform: options.platform,
    grammar: options.bundle.grammar,
    contractHash: options.bundle.contractHash,
    tokenCount: Object.keys(bindings).length,
    tokenBindings: bindings,
    files,
    executable,
    capability,
    limitations,
  });
}

export interface SameContractCheck {
  ok: boolean;
  checked: number;
  mismatches: string[];
}

/** Verify a native lane binds exactly the same tokens as the web bundle. */
export function enforceSameContract(webBundle: GrammarBundle, native: NativeLaneReport): SameContractCheck {
  const mismatches: string[] = [];
  const webEntries = Object.entries(webBundle.cssVariables);
  for (const [key, value] of webEntries) {
    if (!(key in native.tokenBindings)) mismatches.push(`${key}: missing from native lane`);
    else if (native.tokenBindings[key] !== value) {
      mismatches.push(`${key}: web=${value} native=${native.tokenBindings[key]}`);
    }
  }
  for (const key of Object.keys(native.tokenBindings)) {
    if (!(key in webBundle.cssVariables)) mismatches.push(`${key}: native-only token not in web bundle`);
  }
  if (native.contractHash !== webBundle.contractHash) {
    mismatches.push(`contractHash: web=${webBundle.contractHash} native=${native.contractHash}`);
  }
  return { ok: mismatches.length === 0, checked: webEntries.length, mismatches };
}

/** All lane reports for one web bundle, for parity tests. */
export function renderAllNativeLanes(bundle: GrammarBundle, options: { tools?: HostTools; hostPlatform?: string } = {}): NativeLaneReport[] {
  return (["react-native", "flutter", "swiftui", "jetpack-compose"] as NativePlatform[]).map((platform) =>
    renderNativeLane({
      platform,
      bundle,
      ...(options.tools ? { tools: options.tools } : {}),
      ...(options.hostPlatform ? { hostPlatform: options.hostPlatform } : {}),
    }),
  );
}

export function nativeLaneDigest(report: NativeLaneReport): string {
  return sha256Hex(canonicalJson({ platform: report.platform, contractHash: report.contractHash, tokenBindings: report.tokenBindings, files: report.files }));
}

export type NativeGrammar = GrammarId;
