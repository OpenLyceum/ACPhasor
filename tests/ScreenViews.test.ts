/**
 * ScreenViews.test.ts
 *
 * Builds whole screen views and drives them the way a student would, checking
 * that what is drawn agrees with the model: the scopes after a long run, a
 * frequency change and a reset, and that a disposed view lets go of its model.
 */

import { ScreenView } from "scenerystack/sim";
import { describe, expect, it } from "vitest";
import type { RlcCircuitModel } from "../src/common/model/RlcCircuitModel.js";
import type { ConfigurableGraph } from "../src/common/view/graph/ConfigurableGraph.js";
import type { WaveformNode } from "../src/common/view/WaveformNode.js";
import { IntroModel } from "../src/intro/model/IntroModel.js";
import { IntroScreenView } from "../src/intro/view/IntroScreenView.js";
import { PowerModel } from "../src/power/model/PowerModel.js";
import { PowerScreenView } from "../src/power/view/PowerScreenView.js";
import { ACPhasorPreferencesModel } from "../src/preferences/ACPhasorPreferencesModel.js";
import { SeriesRlcModel } from "../src/series-rlc/model/SeriesRlcModel.js";
import { SeriesRlcScreenView } from "../src/series-rlc/view/SeriesRlcScreenView.js";
import { drawnPhase, expectDotsOnCurves, scopeTraces } from "./helpers/scopeTraces.js";

const FRAME = 1 / 60;

type Steppable = { step(dt: number): void };

function run(model: Steppable, view: Steppable, seconds: number): void {
  for (let elapsed = 0; elapsed < seconds; elapsed += FRAME) {
    model.step(FRAME);
    view.step(FRAME);
  }
}

/** The scope draws v leading i by the model's phase, whatever its playhead is doing. */
function expectDrawnPhase(scope: WaveformNode, angularFrequency: number, phase: number): void {
  const [voltage, current] = scopeTraces(scope);
  if (!(voltage && current)) {
    throw new Error("expected a voltage trace and a current trace");
  }
  const difference = drawnPhase(voltage, angularFrequency) - drawnPhase(current, angularFrequency);
  expect(Math.cos(difference - phase)).toBeCloseTo(1, 6);
}

describe("scopes agree with the model after a long run", () => {
  it("Intro", () => {
    const model = new IntroModel();
    const view = new IntroScreenView(model, new ACPhasorPreferencesModel());
    const { scope } = view as unknown as { scope: WaveformNode };
    const check = (): void => {
      expectDotsOnCurves(scope);
      expectDrawnPhase(scope, model.source.angularFrequencyProperty.value, model.phaseProperty.value);
    };
    model.elementTypeProperty.value = "inductor";
    run(model, view, 23.4);
    model.source.frequencyProperty.value = 1.18;
    view.step(FRAME);
    check();
    model.inductanceProperty.value = 3;
    view.step(FRAME);
    check();
    model.reset();
    view.reset();
    check();
  });

  it.each([0.3, 1.18, 4.7])("Series RLC at %s Hz", (frequency) => {
    const model = new SeriesRlcModel();
    const view = new SeriesRlcScreenView(model);
    const { scope } = view as unknown as { scope: WaveformNode };
    const check = (): void => {
      expectDotsOnCurves(scope);
      expectDrawnPhase(scope, model.source.angularFrequencyProperty.value, model.phaseProperty.value);
      // The voltage dot is also the live source voltage.
      const voltage = scopeTraces(scope)[0];
      const shown = voltage?.axis.chartTransform.viewToModelPosition(voltage.cursorDot.center).y;
      expect(shown).toBeCloseTo(model.source.instantaneousVoltage(), 6);
    };
    run(model, view, 23.4);
    model.source.frequencyProperty.value = frequency;
    view.step(FRAME);
    check();
    model.resistanceProperty.value = 11;
    view.step(FRAME);
    check();
    run(model, view, 2.1);
    check();
    model.reset();
    view.reset();
    check();
  });

  it("Power, on both scopes", () => {
    const model = new PowerModel();
    const view = new PowerScreenView(model);
    const { signalScope, powerScope } = view as unknown as { signalScope: WaveformNode; powerScope: WaveformNode };
    const { source } = model.circuit;
    const check = (): void => {
      expectDotsOnCurves(signalScope);
      expectDotsOnCurves(powerScope);
      expectDrawnPhase(signalScope, source.angularFrequencyProperty.value, model.circuit.phaseProperty.value);
      // p = v·i, read off the three dots.
      const values = [...scopeTraces(signalScope), ...scopeTraces(powerScope)].map(
        (trace) => trace.axis.chartTransform.viewToModelPosition(trace.cursorDot.center).y,
      );
      expect((values[0] ?? 0) * (values[1] ?? 0)).toBeCloseTo(values[2] ?? Number.NaN, 6);
    };
    run(model, view, 23.4);
    source.frequencyProperty.value = 1.18;
    view.step(FRAME);
    check();
    model.circuit.resistanceProperty.value = 4;
    view.step(FRAME);
    check();
    model.reset();
    view.reset();
    check();
  });
});

describe("SeriesRlcScreenView", () => {
  it("keeps the graph's curve while nothing changes", () => {
    const model = new SeriesRlcModel();
    const view = new SeriesRlcScreenView(model);
    const { graph } = view as unknown as { graph: ConfigurableGraph };
    const { dataManager } = graph as unknown as { dataManager: { getDataPointCount(): number } };
    graph.getGraphVisibleProperty().value = true;
    for (const frequency of [0.5, 1, 2]) {
      model.source.frequencyProperty.value = frequency;
      view.step(FRAME);
    }
    for (let i = 0; i < 2500; i++) {
      view.step(FRAME);
    }
    expect(dataManager.getDataPointCount()).toBe(3);
  });

  it("lets go of the model on dispose", () => {
    const model = new SeriesRlcModel();
    const { circuit } = model as unknown as { circuit: RlcCircuitModel };
    const watched = [
      circuit.impedanceProperty,
      circuit.phaseProperty,
      circuit.voltagePhasorProperty,
      circuit.currentPhasorProperty,
      circuit.resistorVoltageProperty,
      circuit.inductorVoltageProperty,
      circuit.capacitorVoltageProperty,
      circuit.resonantFrequencyProperty,
      circuit.isAtResonanceProperty,
    ];
    const counts = (): number[] =>
      watched.map((property) => (property as unknown as { getListenerCount(): number }).getListenerCount());
    const before = counts();
    const view = new SeriesRlcScreenView(model);
    expect(view).toBeInstanceOf(ScreenView);
    expect(counts()).not.toEqual(before);
    try {
      view.dispose();
    } catch {
      // Joist's ScreenView cannot itself be disposed: it rejects the pdomOrder that
      // ParallelDOM clears. The view has released its own links by then.
    }
    expect(counts()).toEqual(before);
  });
});
