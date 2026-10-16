# AllyDeck Console Design System Architecture

## Overview
AllyDeck is a console-grade Windows Fullscreen Experience (FSE) gaming launcher engineered specifically for handheld PCs (ASUS ROG Ally, Lenovo Legion Go, Steam Deck, Ayaneo, and GPD devices).

Unlike generic web dashboards or AI-generated SaaS templates, AllyDeck adheres to dedicated console design principles inspired by **SteamOS (Valve CEF)**, **Nintendo Switch (Horizon OS)**, **PlayStation 5**, and **Playnite Fullscreen**.

---

## 1. Anti-AI-Trope Guidelines (Removing "AI-ishness")

Research across modern gaming frontends and design audits identifies common "AI-generated" tropes that break console immersion. AllyDeck strictly eliminates these patterns:

| AI-Generated Trope | Why It Fails On Consoles | AllyDeck Console Standard |
| :--- | :--- | :--- |
| **Purple/Indigo-to-Cyan Gradients** | Generic Dribbble / Vercel AI shorthand that feels like a marketing web page. | **True Obsidian Canvas (`#08090c`)** with a single crimson accent (`#e11d48`) and neutral high-contrast monochromatic structures. (The pre-paint Electron background is `#07080a` to avoid a flash before CSS loads.) |
| **Milky Frosted Glass (`backdrop-blur-md`)** | Costs GPU frame budget on 15W APUs. | **Compromise (measured):** drawers (`#090b10` @ 90%) and the TopNav use one `backdrop-blur-2xl`; small pills use `backdrop-blur-md`. **Never** more than one blurred layer composited over another. If frame-time regressions appear on target hardware, the first lever to pull is dropping these to opaque `#0a0c10`. |
| **9999px Pill Buttons Everywhere** | E-commerce web convention that wastes vertical height and looks like a shopping cart. | **Tactile Console Action Buttons** (8px radius, directional bevel highlight, active mechanical compression). |
| **Fuzzy Cyan/Neon Card Glows** | Low-contrast visual blur that looks messy on 7-inch displays. | **Razor-Sharp 2px High-Contrast Focus Ring** with elevation lift and deep directional drop shadows. |
| **Artificial Neon Radial Blobs** | Synthetic colored circles placed randomly behind cards. | **Dynamic Ambient Key Art Bloom**: the selected game's official backdrop softly blooms into the dark background (`blur-3xl`, 25% opacity) via a **two-layer crossfade** (`AmbientBackdrop` in App.tsx) — never a remount, which would hard-cut and re-raster. |
| **Missing Gamepad Prompts** | Web apps assume a mouse/touchscreen and leave gamepad users guessing. | **Persistent Docked Controller Legend**: Permanent footer bar displaying `[A] Play`, `[X] Details`, `[Y] Favorite`, `[LB/RB] Filter`, `[View] Settings`, and `[Menu] QAM`. Destructive actions route through an **in-app gamepad-dismissible confirm** (never `window.confirm` — it is not dismissible by gamepad). |

---

## 2. Layout Geometry & Viewport Rules

1. **Edge-to-Edge Canvas (Never Use CSS `zoom`)**:
   - CSS `zoom` recalculates device pixels and shrinks the render boundary below window dimensions, revealing an unrendered grey Electron void.
   - The root viewport is permanently locked at `100vw × 100vh` (`fixed inset-0`).
   - Density is controlled through **Card Size (Small / Medium / Large)**, **Columns (Auto / Manual 3–10)**, and **Hero Banner Mode (On / Compact / Off)**.

2. **Dual-Drawer Standard**:
   - **Left Drawer (`CFG`)**: System Configuration, Storage Scanners, Cover Management, Audio (420–440px, `#090b10` @ 90% translucent carbon, slides in from the left).
   - **Right Drawer (`QAM`)**: ROG Command Center hardware telemetry, TDP power limits, display refresh rate, volume, brightness (420–440px, matches CFG, slides in from the right).
   - A third surface exists for deep editing: **GameDetailModal**, a fullscreen stage with its own tab bar and duplicated console-footer legend.
   - Symmetrical drawer dimensions ensure seamless muscle memory.

3. **Gamepad 2D Traversal**:
   - Avoid horizontal overflow pills in sidebars.
   - Use a **3×2 Category Matrix** inside drawers so all categories remain visible on screen without clipping, reachable in 1–2 D-pad clicks.
   - Shoulder bumpers (`LB` / `RB`) cycle top-level library filters.

---

## 3. Typography & Hardware Telemetry

- **Font Family**: Clean geometric sans (`Inter` / `Plus Jakarta Sans`) paired with monospace telemetry (`Geist Mono`).
- **Telemetry Indicators**: Real-time APU wattage (`15W`), display refresh rate (`120Hz VRR`), battery percentage with active charge indicator, and device hardware badge (`ROG`, `PAD`, `PC`).
- **Face Button Badges**: Colored physical glyphs representing standard controller hardware:
  - Green `[A]` (Confirm / Launch)
  - Red `[B]` (Back / Dismiss)
  - Blue `[X]` (Inspect / Details)
  - Yellow `[Y]` (Favorite Toggle)
  - Physical pill outlines for `[LB]`, `[RB]`, `[View]`, and `[Menu]`.
