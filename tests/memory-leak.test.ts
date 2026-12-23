/**
 * Fleet-standard memory-leak regression suite (SceneryStackTemplate / QubitSketch pattern).
 *
 * Creates a disposable model object inside a function boundary, disposes it, forces
 * garbage collection via global.gc (--expose-gc in vitest.config.ts), then asserts via
 * WeakRef that the object was collected. V8 requires a function boundary (not merely
 * a block scope) so local strong references die when the helper returns.
 */

import {
  DerivedProperty,
  Property,
  type ReadOnlyProperty,
  StringProperty,
  type TReadOnlyProperty,
} from "scenerystack/axon";
import { Range, Vector2 } from "scenerystack/dot";
import { ModelViewTransform2 } from "scenerystack/phetcommon";
import { Node } from "scenerystack/scenery";
import type { NumberDisplay } from "scenerystack/scenery-phet";
import { describe, expect, it } from "vitest";
import ACPhasorColors from "../src/ACPhasorColors.js";
import { CAPACITANCE_RANGE_F, INDUCTANCE_RANGE_H } from "../src/ACPhasorConstants.js";
import { ACSourceModel } from "../src/common/model/ACSourceModel.js";
import { Phasor } from "../src/common/model/Phasor.js";
import { RlcCircuitModel } from "../src/common/model/RlcCircuitModel.js";
import { TimeModel } from "../src/common/TimeModel.js";
import { ACPhasorNumberControl } from "../src/common/view/ACPhasorNumberControl.js";
import { ACPhasorReadout } from "../src/common/view/ACPhasorReadout.js";
import { CircuitDiagramNode } from "../src/common/view/CircuitDiagramNode.js";
import { ConfigurableGraph } from "../src/common/view/graph/ConfigurableGraph.js";
import { GraphControlsPanel } from "../src/common/view/graph/GraphControlsPanel.js";
import type { PlottableProperty } from "../src/common/view/graph/PlottableProperty.js";
import { InductorNode } from "../src/common/view/InductorNode.js";
import { PhaseArcNode } from "../src/common/view/PhaseArcNode.js";
import { PhasorChainNode } from "../src/common/view/PhasorChainNode.js";
import { PhasorNode } from "../src/common/view/PhasorNode.js";
import { ResistorNode } from "../src/common/view/ResistorNode.js";
import { IntroModel } from "../src/intro/model/IntroModel.js";
import { IntroScreenSummaryContent } from "../src/intro/view/IntroScreenSummaryContent.js";
import { PowerModel } from "../src/power/model/PowerModel.js";
import { PowerScreenSummaryContent } from "../src/power/view/PowerScreenSummaryContent.js";
import { ResonanceModel } from "../src/resonance/model/ResonanceModel.js";
import { ResonanceScreenSummaryContent } from "../src/resonance/view/ResonanceScreenSummaryContent.js";
import { SeriesRlcModel } from "../src/series-rlc/model/SeriesRlcModel.js";
import { SeriesRlcScreenSummaryContent } from "../src/series-rlc/view/SeriesRlcScreenSummaryContent.js";
import { describeDisposalLeaks, forceGC } from "./helpers/memoryLeak.js";

/** Outlive screen-summary / panel cases so a missed unlink fails the WeakRef check. */
const introSummaryModel = new IntroModel();
const powerSummaryModel = new PowerModel();
const resonanceSummaryModel = new ResonanceModel();
const seriesRlcSummaryModel = new SeriesRlcModel();
const graphPlotA: PlottableProperty = { name: "Frequency", property: new Property(1), unit: "Hz" };
const graphPlotB: PlottableProperty = { name: "Current", property: new Property(0.2), unit: "A" };
const graphXProperty = new Property(graphPlotA);
const graphYProperty = new Property(graphPlotB);
const graphListParent = new Node();

function createAndDisposeTimeModel(): WeakRef<object> {
  const model = new TimeModel();
  const ref = new WeakRef<object>(model);
  model.dispose();
  return ref;
}

/** Builds one screen model, disposes it, and hands back only a WeakRef to it. */
function createAndDisposeModel(create: () => { dispose(): void }): WeakRef<object> {
  const model = create();
  const ref = new WeakRef<object>(model);
  model.dispose();
  return ref;
}

/**
 * Whether `property` has any linked listeners.
 *
 * `TReadOnlyProperty` exposes only `hasListener(listener)`; `hasListeners()` lives
 * on `ReadOnlyProperty` but is omitted from the interface type.
 */
function hasAnyListeners<T>(property: TReadOnlyProperty<T>): boolean {
  return (property as ReadOnlyProperty<T>).hasListeners();
}

/**
 * Number of listeners currently attached to `property`.
 *
 * Axon's TinyEmitter exposes getListenerCount() publicly but ReadOnlyProperty
 * re-declares it private, so the cast is deliberate. The public alternative,
 * hasListeners(), is too coarse when the property always carries baseline listeners.
 */
function listenerCount<T>(property: TReadOnlyProperty<T>): number {
  return (property as unknown as { getListenerCount(): number }).getListenerCount();
}

describe("Memory leak regression", () => {
  it("TimeModel is collected after dispose", async () => {
    const ref = createAndDisposeTimeModel();
    await forceGC(ref);
    expect(ref.deref()).toBeUndefined();
  });

  it("double dispose() does not throw", () => {
    const model = new TimeModel();
    model.dispose();
    expect(() => model.dispose()).not.toThrow();
  });

  it("repeated create/dispose cycles leave no survivors", async () => {
    const refs: WeakRef<object>[] = [];
    for (let i = 0; i < 10; i++) {
      refs.push(createAndDisposeTimeModel());
    }
    await forceGC(refs);
    const survivors = refs.filter((r) => r.deref() !== undefined).length;
    expect(survivors).toBe(0);
  });

  /**
   * The screen models are where the biggest listener graphs in the sim live:
   * {@link RlcCircuitModel} alone builds seventeen DerivedProperties over a
   * composed source. A screen swap discards a model, so every one of those has
   * to come apart again — otherwise the source's frequency Property accumulates
   * a fresh set of listeners for every screen ever opened, and goes on driving
   * all of them.
   */
  describe("models release their derived Properties", () => {
    it("RlcCircuitModel lets go of its own inputs on dispose", () => {
      const circuit = new RlcCircuitModel();
      // Z listens to all three elements and to ω; ω listens to f.
      expect(circuit.resistanceProperty.hasListeners()).toBe(true);
      expect(circuit.inductanceProperty.hasListeners()).toBe(true);
      expect(circuit.capacitanceProperty.hasListeners()).toBe(true);
      expect(circuit.source.frequencyProperty.hasListeners()).toBe(true);
      expect(circuit.source.amplitudeProperty.hasListeners()).toBe(true);

      circuit.dispose();

      expect(circuit.resistanceProperty.hasListeners()).toBe(false);
      expect(circuit.inductanceProperty.hasListeners()).toBe(false);
      expect(circuit.capacitanceProperty.hasListeners()).toBe(false);
      expect(circuit.source.frequencyProperty.hasListeners()).toBe(false);
      expect(circuit.source.amplitudeProperty.hasListeners()).toBe(false);
    });

    it("PowerModel's power Properties let go of the circuit on dispose", () => {
      const model = new PowerModel();
      expect(hasAnyListeners(model.circuit.phaseProperty)).toBe(true);

      model.dispose();

      expect(hasAnyListeners(model.circuit.phaseProperty)).toBe(false);
      expect(model.circuit.source.frequencyProperty.hasListeners()).toBe(false);
    });

    it("IntroModel lets go of its element selection on dispose", () => {
      const model = new IntroModel();
      expect(model.elementTypeProperty.hasListeners()).toBe(true);

      model.dispose();

      expect(model.elementTypeProperty.hasListeners()).toBe(false);
      expect(model.source.frequencyProperty.hasListeners()).toBe(false);
    });

    it.each([
      ["IntroModel", () => new IntroModel()],
      ["SeriesRlcModel", () => new SeriesRlcModel()],
      ["ResonanceModel", () => new ResonanceModel()],
      ["PowerModel", () => new PowerModel()],
      ["RlcCircuitModel", () => new RlcCircuitModel()],
    ] as const)("%s is collected after dispose", async (_name, create) => {
      const ref = createAndDisposeModel(create);
      await forceGC(ref);
      expect(ref.deref()).toBeUndefined();
    });
  });

  /**
   * These view nodes all link Properties owned by someone else — a screen's
   * display phasors, a model's frequency — and those Properties outlive the node
   * by design. A missed unlink is therefore the leak that matters: the model
   * keeps a listener that keeps the whole node graph alive, and it keeps firing.
   *
   * The assertion is on the listener, not on a WeakRef: a scenery Node is reached
   * from enough long-lived machinery that it is not reliably collectable in a
   * test process, so "was it collected" would be a flaky proxy for the thing
   * actually at stake, which is whether the node let go of the Property.
   */
  describe("view nodes that link outside Properties", () => {
    const modelViewTransform = ModelViewTransform2.createSinglePointScaleInvertedYMapping(
      Vector2.ZERO,
      new Vector2(100, 100),
      100,
    );

    it("PhasorNode unlinks its phasor on dispose", () => {
      const phasorProperty = new Property(Phasor.ZERO);
      expect(phasorProperty.hasListeners()).toBe(false);

      const node = new PhasorNode(phasorProperty, modelViewTransform, { showProjection: "real" });
      expect(phasorProperty.hasListeners()).toBe(true);

      node.dispose();
      expect(phasorProperty.hasListeners()).toBe(false);
      expect(() => {
        phasorProperty.value = new Phasor(1, 0);
      }).not.toThrow();
    });

    it("PhasorNode follows and then releases its projectionVisibleProperty", () => {
      const phasorProperty = new Property(new Phasor(1, Math.PI / 3));
      const projectionVisibleProperty = new Property(true);
      const node = new PhasorNode(phasorProperty, modelViewTransform, {
        showProjection: "real",
        projectionVisibleProperty: projectionVisibleProperty,
      });
      const projectionLayer = node.children[0];
      expect(projectionLayer?.visible).toBe(true);
      expect(projectionVisibleProperty.hasListeners()).toBe(true);

      projectionVisibleProperty.value = false;
      expect(projectionLayer?.visible).toBe(false);

      node.dispose();
      expect(projectionVisibleProperty.hasListeners()).toBe(false);
    });

    it("PhasorChainNode unlinks every link and its resultant on dispose", () => {
      const first = new Property(Phasor.ZERO);
      const second = new Property(Phasor.ZERO);
      const resultant = new Property(Phasor.ZERO);

      const node = new PhasorChainNode(
        [
          { property: first, fill: "red", label: "V<sub>R</sub>" },
          { property: second, fill: "green", label: "V<sub>L</sub>" },
        ],
        modelViewTransform,
        { resultant: { property: resultant, fill: "white", label: "V" } },
      );
      expect(first.hasListeners()).toBe(true);
      expect(second.hasListeners()).toBe(true);
      expect(resultant.hasListeners()).toBe(true);

      node.dispose();
      // The chained tails are derived from earlier links, so a link left behind
      // here would go unnoticed until the second phasor in a chain stopped moving.
      expect(first.hasListeners()).toBe(false);
      expect(second.hasListeners()).toBe(false);
      expect(resultant.hasListeners()).toBe(false);
    });

    it("PhaseArcNode unlinks both angles on dispose", () => {
      const fromAngle = new Property(0);
      const toAngle = new Property(Math.PI / 2);

      const node = new PhaseArcNode(fromAngle, toAngle, modelViewTransform);
      expect(fromAngle.hasListeners()).toBe(true);
      expect(toAngle.hasListeners()).toBe(true);

      node.dispose();
      expect(fromAngle.hasListeners()).toBe(false);
      expect(toAngle.hasListeners()).toBe(false);
    });

    it("a power triangle built on a PowerModel lets go of it on dispose", () => {
      // The shape the Power screen actually builds: a chain of Properties derived
      // from the model, feeding a PhasorChainNode. A missed unlink here would
      // leave the model redrawing a triangle belonging to a discarded screen.
      const model = new PowerModel();
      const scale = new DerivedProperty([model.apparentPowerPhasorProperty], () => 1);
      const scaledReal = new DerivedProperty([model.realPowerPhasorProperty, scale], (phasor) => phasor);
      const scaledReactive = new DerivedProperty([model.reactivePowerPhasorProperty, scale], (phasor) => phasor);
      const scaledApparent = new DerivedProperty([model.apparentPowerPhasorProperty, scale], (phasor) => phasor);

      const node = new PhasorChainNode(
        [
          { property: scaledReal, fill: "red", label: "P" },
          { property: scaledReactive, fill: "green", label: "Q" },
        ],
        modelViewTransform,
        { resultant: { property: scaledApparent, fill: "orange", label: "S" } },
      );
      expect(scaledReal.hasListeners()).toBe(true);
      expect(scaledApparent.hasListeners()).toBe(true);

      node.dispose();
      expect(scaledReal.hasListeners()).toBe(false);
      expect(scaledReactive.hasListeners()).toBe(false);
      expect(scaledApparent.hasListeners()).toBe(false);

      // And the model's own Properties go quiet once the derived ones are gone.
      for (const derived of [scaledReal, scaledReactive, scaledApparent, scale]) {
        derived.dispose();
      }
      expect(hasAnyListeners(model.realPowerPhasorProperty)).toBe(false);
      expect(hasAnyListeners(model.apparentPowerPhasorProperty)).toBe(false);
    });

    it("ResistorNode unlinks its resistance on dispose", () => {
      const resistanceProperty = new Property(47);

      const node = new ResistorNode({ resistanceProperty: resistanceProperty });
      expect(resistanceProperty.hasListeners()).toBe(true);

      node.dispose();
      expect(resistanceProperty.hasListeners()).toBe(false);
    });

    it("InductorNode unlinks its inductance on dispose", () => {
      const inductanceProperty = new Property(2);

      const node = new InductorNode({
        inductanceProperty: inductanceProperty,
        inductanceRange: INDUCTANCE_RANGE_H,
      });
      expect(inductanceProperty.hasListeners()).toBe(true);

      node.dispose();
      expect(inductanceProperty.hasListeners()).toBe(false);
    });

    it("CircuitDiagramNode lets go of every slot Property on dispose", () => {
      // The Intro screen's shape: one slot whose type follows a Property, with
      // all three element values bound. Three parts are built, so three sets of
      // listeners go onto the model — every screen swap would add another.
      const typeProperty = new Property<"resistor" | "inductor" | "capacitor">("resistor");
      const resistanceProperty = new Property(47);
      const inductanceProperty = new Property(2);
      const capacitanceProperty = new Property(0.5);
      const voltageProperty = new Property(new Phasor(5, 0));

      const node = new CircuitDiagramNode({
        sourceVoltageProperty: voltageProperty,
        slots: [
          {
            typeProperty: typeProperty,
            resistanceProperty: resistanceProperty,
            inductanceProperty: inductanceProperty,
            inductanceRange: INDUCTANCE_RANGE_H,
            capacitanceProperty: capacitanceProperty,
            capacitanceRange: CAPACITANCE_RANGE_F,
            voltageProperty: voltageProperty,
          },
        ],
      });
      expect(typeProperty.hasListeners()).toBe(true);
      expect(resistanceProperty.hasListeners()).toBe(true);
      expect(inductanceProperty.hasListeners()).toBe(true);
      expect(capacitanceProperty.hasListeners()).toBe(true);

      node.dispose();

      expect(typeProperty.hasListeners()).toBe(false);
      expect(resistanceProperty.hasListeners()).toBe(false);
      expect(inductanceProperty.hasListeners()).toBe(false);
      expect(capacitanceProperty.hasListeners()).toBe(false);
    });

    it("ConfigurableGraph lets go of the global color it darkens, and never links its data", () => {
      const frequencyProperty = new Property(1);
      const currentProperty = new Property(0.2);
      const plottables: PlottableProperty[] = [
        { name: "Frequency", property: frequencyProperty, unit: "Hz" },
        { name: "Current", property: currentProperty, unit: "A" },
      ];
      // The header bar darkens a *global* color Property, so a graph that never
      // let go of it would leak once per construction for the life of the sim.
      const before = listenerCount(ACPhasorColors.panelBackgroundColorProperty);

      const first = plottables[0];
      const second = plottables[1];
      if (!(first && second)) {
        throw new Error("expected two plottable properties");
      }
      const graph = new ConfigurableGraph(plottables, first, second, 300, 200, new Node());
      expect(listenerCount(ACPhasorColors.panelBackgroundColorProperty)).toBeGreaterThan(before);
      // The axis Properties are sampled once per frame, never linked.
      expect(frequencyProperty.hasListeners()).toBe(false);
      expect(currentProperty.hasListeners()).toBe(false);

      graph.dispose();
      expect(listenerCount(ACPhasorColors.panelBackgroundColorProperty)).toBe(before);
    });

    it("a logarithmic ACPhasorNumberControl unbridges from its model Property", () => {
      // The log bridge links the model Property in both directions. Left in
      // place it would go on writing 10^(slider) back into the model after the
      // screen holding it was gone.
      const frequencyProperty = new Property(1);
      const control = new ACPhasorNumberControl(
        new StringProperty("Frequency"),
        frequencyProperty,
        new Range(0.02, 5),
        new StringProperty("{{value}} Hz"),
        { logarithmic: true },
      );
      expect(frequencyProperty.hasListeners()).toBe(true);

      control.dispose();
      expect(frequencyProperty.hasListeners()).toBe(false);
      frequencyProperty.value = 2;
      expect(frequencyProperty.value).toBe(2);
    });

    it("ACPhasorReadout exposes its value to the PDOM and unlinks on dispose", () => {
      const valueProperty = new Property(12.345);
      const readout = new ACPhasorReadout(
        new StringProperty("Impedance"),
        valueProperty,
        new StringProperty("{{value}} Ω"),
        new Range(0, 100),
        1,
      );
      expect(readout.accessibleParagraph).toBe("Impedance 12.3 Ω");
      expect(valueProperty.hasListeners()).toBe(true);

      readout.dispose();
      expect(valueProperty.hasListeners()).toBe(false);
    });

    it("ACPhasorReadout never shows a negative zero", () => {
      const valueProperty = new Property(-0.0004);
      const readout = new ACPhasorReadout(
        new StringProperty("Phase"),
        valueProperty,
        new StringProperty("{{value}}°"),
        new Range(-90, 90),
        0,
      );
      const display = readout.children[1] as NumberDisplay;
      expect(readout.accessibleParagraph).toBe("Phase 0°");
      expect(display.valueStringProperty.value.replace(/[\u202a\u202c]/g, "")).toBe("0°");
      valueProperty.value = -12.6;
      expect(readout.accessibleParagraph).toBe("Phase -13°");
      readout.dispose();
    });

    it("a zero phasor draws no arrow", () => {
      const phasorProperty = new Property(new Phasor(1, 0));
      const node = new PhasorNode(phasorProperty, modelViewTransform);
      expect(node.children.some((child) => child.visible && child.bounds.isValid())).toBe(true);
      phasorProperty.value = Phasor.ZERO;
      expect(node.children.every((child) => !(child.visible && child.bounds.isValid()))).toBe(true);
      node.dispose();
    });
  });
});

describeDisposalLeaks([
  { name: "IntroModel", create: () => new IntroModel() },
  { name: "PowerModel", create: () => new PowerModel() },
  { name: "ResonanceModel", create: () => new ResonanceModel() },
  { name: "SeriesRlcModel", create: () => new SeriesRlcModel() },
  { name: "TimeModel", create: () => new TimeModel(), idempotentDispose: true },
  { name: "ACSourceModel", create: () => new ACSourceModel() },
  { name: "RlcCircuitModel", create: () => new RlcCircuitModel() },
  { name: "CircuitDiagramNode", create: () => new CircuitDiagramNode() },
  { name: "InductorNode", create: () => new InductorNode() },
  { name: "ResistorNode", create: () => new ResistorNode() },
  {
    name: "IntroScreenSummaryContent",
    create: () => new IntroScreenSummaryContent(introSummaryModel),
    keepAlive: () => [introSummaryModel],
  },
  {
    name: "PowerScreenSummaryContent",
    create: () => new PowerScreenSummaryContent(powerSummaryModel),
    keepAlive: () => [powerSummaryModel],
  },
  {
    name: "ResonanceScreenSummaryContent",
    create: () => new ResonanceScreenSummaryContent(resonanceSummaryModel),
    keepAlive: () => [resonanceSummaryModel],
  },
  {
    name: "SeriesRlcScreenSummaryContent",
    create: () => new SeriesRlcScreenSummaryContent(seriesRlcSummaryModel),
    keepAlive: () => [seriesRlcSummaryModel],
  },
  {
    name: "GraphControlsPanel",
    create: () => new GraphControlsPanel([graphPlotA, graphPlotB], graphXProperty, graphYProperty, 300),
    keepAlive: () => [graphXProperty, graphYProperty, graphPlotA.property, graphPlotB.property],
  },
  {
    // ConfigurableGraph builds its GraphInteractionHandler (drag, resize, header and
    // tick wiring) and disposes it in its own dispose().
    // memory-leak-covers: GraphInteractionHandler (built and disposed by ConfigurableGraph)
    name: "ConfigurableGraph",
    create: () => new ConfigurableGraph([graphPlotA, graphPlotB], graphPlotA, graphPlotB, 300, 200, graphListParent),
    keepAlive: () => [graphPlotA.property, graphPlotB.property, graphListParent],
  },
]);
