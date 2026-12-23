# AC Phasor — Implementation Notes

An AC phasor simulation with resistor (R), inductor (L), and capacitor (C) across
four screens: Intro, Series RLC, Resonance, and Power. Screens 2–4 share
`RlcCircuitModel` for the series loop. Educator-facing physics and ranges are in
[model.md](./model.md).

## Architecture

Entry point: `src/main.ts` imports `./brand.js` first (`main → brand → splash → assert → init`),
registers all four screens, and wires Preferences (Visual: Projector Mode and Interactive
Highlights; Simulation: `src/preferences/ACPhasorPreferencesNode.ts`; Language: dynamic locale).
Theme, constants, namespace, and localized strings live in `src/ACPhasorColors.ts`,
`src/ACPhasorConstants.ts`, `src/ACPhasorNamespace.ts`, and `src/i18n/StringManager.ts`
(`strings_en.json`, `strings_es.json`, `strings_fr.json`).

```
src/intro/                    IntroScreen, IntroModel, IntroScreenView,
                              IntroScreenSummaryContent, IntroKeyboardHelpContent
src/series-rlc/               SeriesRlcScreen, SeriesRlcModel, SeriesRlcScreenView,
                              SeriesRlcScreenSummaryContent, SeriesRlcKeyboardHelpContent
src/resonance/                ResonanceScreen, ResonanceModel, ResonanceScreenView,
                              ResonanceScreenSummaryContent, ResonanceKeyboardHelpContent
src/power/                    PowerScreen, PowerModel, PowerScreenView,
                              PowerScreenSummaryContent, PowerKeyboardHelpContent

src/common/model/
  ├─ Phasor.ts                immutable A·cos(ωt+φ) over dot's Complex
  ├─ Impedance.ts             Z_R / Z_L / Z_C, series and resonance helpers
  ├─ ACSourceModel.ts         composable sinusoidal source
  └─ RlcCircuitModel.ts       series RLC loop shared by screens 2–4
                              (element voltages, Z, I, φ, f₀, Q, half-power band,
                               off-frequency impedanceAt / currentAmplitudeAt / phaseAt)

src/common/view/
  ├─ PhasorDiagramNode.ts     complex-plane backdrop; supplies the transform
  ├─ PhasorNode.ts            one arrow, with optional free tail and projection line
  ├─ PhasorChainNode.ts       an ordered set of phasors, head-to-tail or from the origin
  ├─ PhaseArcNode.ts          the labelled wedge between two angles
  ├─ WaveformNode.ts          multi-trace, dual-axis oscilloscope with a playhead;
                              a trace may ride a DC offset and shade to zero in two colors
  ├─ FrequencyResponseNode.ts quantity vs. log frequency; operating-point marker,
                              f₀ line, half-power band
  ├─ axisScale.ts             1–2–5 niceStep / formatTickValue shared by both charts
  ├─ formatCaption.ts         caption formatting helper
  ├─ CircuitDiagramNode.ts    pictorial loop with flowing charge
  ├─ CircuitElementNode.ts    base terminal convention for pictorial elements
  ├─ ResistorNode.ts, InductorNode.ts, CapacitorNode.ts, ACSourceNode.ts
  ├─ CircuitSymbols.ts        schematic R / L / C glyphs
  ├─ ACPhasorNumberControl.ts pre-themed NumberControl, linear or logarithmic
  ├─ ACPhasorReadout.ts       one "label + value badge" row with PDOM paragraph
  └─ graph/
       ├─ ConfigurableGraph.ts      draggable/resizable/zoomable Y-vs-X explorer overlay
       ├─ GraphControlsPanel.ts     axis combo boxes and zoom/reset controls
       ├─ GraphDataManager.ts       rolling sample buffer, auto-scale, fading trail
       ├─ GraphInteractionHandler.ts pointer, touch, wheel, and keyboard pan/move/resize
       └─ PlottableProperty.ts      axis quantity descriptor

src/common/
  ├─ ACPhasorScreenIcons.ts   home / nav icons for all four screens
  ├─ ACPhasorPanel.ts         pre-themed panel (uses ACPhasorColors)
  ├─ ACPhasorButtonOptions.ts flat button / combo-box option bundles
  ├─ ACPhasorFonts.ts         shared font definitions
  └─ TimeModel.ts             composable play/pause + elapsed time (0.25×, 1×, 2×)

src/preferences/
  ├─ ACPhasorPreferencesModel.ts   showProjectionsProperty (from ?showProjections)
  ├─ ACPhasorPreferencesNode.ts    Preferences → Simulation tab content
  └─ acPhasorQueryParameters.ts    startup query-parameter registry
```

Data flows Model → View through AXON `Property` objects. The view never integrates
physics; the model never imports scenery.

## Screen intents

| Screen | Purpose | State |
|---|---|---|
| Intro | Pick R, L, or C; rotating V/I phasor clock with the phase angle marked and each tip projected onto the real axis, beside a dual-trace v(t)/i(t) scope | Built |
| Series RLC | Rotating voltage triangle and the static impedance triangle it is similar to, switchable between head-to-tail and common-origin, plus a scope, resonance callout, and toggleable `ConfigurableGraph` overlay | Built |
| Resonance | Same RLC circuit across the frequency dial: stacked \|I\| and φ vs. log f (`FrequencyResponseNode`), f₀ and half-power band, impedance triangle, logarithmic auto-sweep (`isSweepingProperty`) | Built |
| Power | Dual scopes for v/i and shaded p(t)=v·i (2ω swing on a P offset), power triangle P+jQ=S via `PhasorChainNode`, power-factor readout | Built |

Resonance opens on dedicated element defaults (`RESONANCE_SCREEN_*` in
`src/ACPhasorConstants.ts`) so Q is high enough for a visible peak. The sweep reads
progress back out of the frequency Property (log travel over
`FREQUENCY_SWEEP_DURATION_S`), so grabbing the slider mid-sweep continues from
wherever it was left. Power derives P, Q, S, and cos φ from the shared circuit’s
peak V, I, and φ; amplitudes are peak throughout, hence the factors of ½.

## Query parameters and preferences

Declared and documented in `src/preferences/acPhasorQueryParameters.ts`; all are `public`.

| Parameter | Type (default) | Effect | Live preference? |
|---|---|---|---|
| `showProjections` | boolean (`true`) | The dashed drop from each phasor tip onto the real axis on the Intro screen's phasor clock. `IntroScreenView` passes `showProjectionsProperty` to both `PhasorNode`s as `projectionVisibleProperty`. | Yes: Preferences → Simulation checkbox |
| `tipToTail` | boolean (`true`) | Initial (and Reset All) state of the Series RLC "Tip to tail" checkbox, read by `SeriesRlcScreenView`. `false` opens on the common-origin view. | No: the play-area checkbox is the runtime control |

`main.ts` builds one `ACPhasorPreferencesModel` and passes it positionally to `IntroScreen`.
Reset All does not touch preferences.

## Key design decisions

### Layout-stability invariants

Three pieces of this codebase exist to stop the layout moving while the physics does.
Breaking any of them shows up as the whole screen jittering once per cycle.

1. **`WaveformNode` freezes its `localBounds` at construction** and clips traces to the
   chart. An auto-scaling axis, a changing tick label, and a retuned time window
   therefore never resize it. Its vertical scale also snaps to a 1–2–5 sequence rather
   than tracking the amplitude, so the axis holds still through small changes.
2. **`CircuitDiagramNode` freezes its footprint at the worst case** — every element of
   every slot visible, every capacitor at full plate size — before applying visibility
   bindings. Anything new that can grow the bounds must be built before that point.
3. **`InductorNode` freezes its own `localBounds` to include the full flux extent.**
   The field loops are hidden at low current, and hidden children are out of bounds, so
   without this the part (and the diagram that sized itself from it) would breathe.

`tests/WaveformNode.test.ts` guards the first of these directly.

### Two decorations that carry the physics

- **The inductor's field loops** (`InductorNode.setFluxState`) sit at radius
  `inner + (k + |i|/i_peak)·spacing`. Their *position* is therefore the field and their
  radial *speed* is `spacing · d|i|/dt`, proportional to |v_L| = |L·di/dt|. The loops
  hang motionless at the current peak, exactly where the ± EMF marks vanish, and race
  through the zero crossing where those marks are strongest. Being a pure function of
  the instantaneous field, it survives pause, step-forward and reset without drifting.
- **The carriers in `CircuitDiagramNode`** are displaced by q(t) = ∫i dt, so their
  velocity is the current. A capacitor cuts the loop and they queue against the plate,
  which makes the visible pile the stored charge.

## Accessibility and keyboard paths

- **Screen summaries and PDOM order:** Each screen supplies its own
  `*ScreenSummaryContent` subclass with live `currentDetailsContent` over model state,
  a per-screen `*KeyboardHelpContent`, and explicit `pdomPlayAreaNode.pdomOrder` and
  `pdomControlAreaNode.pdomOrder` (never setting `pdomOrder` on `ScreenView`).
- **`ConfigurableGraph` keyboard paths (`src/common/view/graph/GraphInteractionHandler.ts`):**
  - The plot area (`chartRectangle`) is focusable with a `RichDragListener` so arrow keys
    (and Shift for fine steps) pan both X and Y ranges; the pointer-only X- and Y-axis
    strip drag listeners therefore require no separate keyboard path of their own.
  - The header bar is focusable with a `KeyboardListener` (arrow keys move the graph by
    10 px per press).
  - The bottom-right corner handle is focusable with a `KeyboardListener` (arrow keys
    resize the graph by 10 px per press down to `200 × 80` px).

## Disposal

- Every model disposes its owned Properties in reverse construction order (derived leaves
  before composed `TimeModel` / `ACSourceModel` / `RlcCircuitModel`, never disposing an
  aliased Property twice).
- Every view node that links external Properties exposes `dispose()` and releases its
  listeners before `super.dispose()`. `ConfigurableGraph` dispose-chains
  `GraphInteractionHandler`.

## Testing

- Physics and chart unit tests: `tests/Phasor.test.ts`, `tests/Impedance.test.ts`,
  `tests/ACSourceModel.test.ts`, `tests/RlcCircuitModel.test.ts`, `tests/IntroModel.test.ts`,
  `tests/SeriesRlcModel.test.ts`, `tests/ResonanceModel.test.ts`, `tests/PowerModel.test.ts`,
  `tests/WaveformNode.test.ts` (including frozen-bounds stability),
  `tests/FrequencyResponseNode.test.ts`, `tests/ACPhasorNumberControl.test.ts`,
  `tests/ConfigurableGraph.test.ts`, `tests/ScreenViews.test.ts`, and `tests/TimeModel.test.ts`.
- Disposal regression: `tests/memory-leak.test.ts` (`describeDisposalLeaks` for all models,
  screen summaries, `CircuitDiagramNode`, `InductorNode`, `ResistorNode`,
  `GraphControlsPanel`, and `GraphInteractionHandler`, plus listener-detach assertions for
  `PhasorNode`, `PhasorChainNode`, `PhaseArcNode`, `ConfigurableGraph`,
  `ACPhasorNumberControl`, and `ACPhasorReadout`).
