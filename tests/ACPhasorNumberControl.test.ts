/**
 * ACPhasorNumberControl.test.ts
 *
 * Covers the logarithmic-slider bridge. The control drives an intermediate
 * log-space Property, and the round trip through 10^log₁₀(x) is not exact, so the
 * risk is that the bridge either drifts, ping-pongs, or fails range validation at
 * the ends of the range — none of which is visible until a slider is dragged.
 */

import { NumberProperty, Property, StringProperty } from "scenerystack/axon";
import { Range } from "scenerystack/dot";
import type { Node } from "scenerystack/scenery";
import { NumberDisplay } from "scenerystack/scenery-phet";
import { ArrowButton } from "scenerystack/sun";
import { describe, expect, it } from "vitest";
import {
  AC_AMPLITUDE_RANGE_V,
  AC_FREQUENCY_RANGE_HZ,
  CAPACITANCE_RANGE_F,
  INDUCTANCE_RANGE_H,
  RESISTANCE_RANGE_OHMS,
} from "../src/ACPhasorConstants.js";
import { RlcCircuitModel } from "../src/common/model/RlcCircuitModel.js";
import { ACPhasorNumberControl } from "../src/common/view/ACPhasorNumberControl.js";

describe("ACPhasorNumberControl", () => {
  it("builds a linear control", () => {
    const resistanceProperty = new NumberProperty(10, { range: new Range(1, 100) });
    const control = new ACPhasorNumberControl(
      new StringProperty("Resistance"),
      resistanceProperty,
      new Range(1, 100),
      new StringProperty("{{value}} Ω"),
      { decimalPlaces: 0 },
    );

    resistanceProperty.value = 47;
    expect(resistanceProperty.value).toBe(47);

    control.dispose();
  });

  describe("logarithmic", () => {
    it("holds the model value through a round trip, including at both ends", () => {
      const frequencyProperty = new NumberProperty(1, { range: AC_FREQUENCY_RANGE_HZ });
      const control = new ACPhasorNumberControl(
        new StringProperty("Frequency"),
        frequencyProperty,
        AC_FREQUENCY_RANGE_HZ,
        new StringProperty("{{value}} Hz"),
        { logarithmic: true },
      );

      for (const value of [AC_FREQUENCY_RANGE_HZ.min, 0.159, 1, 3.3, AC_FREQUENCY_RANGE_HZ.max]) {
        frequencyProperty.value = value;
        expect(frequencyProperty.value).toBeCloseTo(value, 9);
      }

      control.dispose();
    });

    it("follows a reset of the model Property", () => {
      const frequencyProperty = new NumberProperty(1, { range: AC_FREQUENCY_RANGE_HZ });
      const control = new ACPhasorNumberControl(
        new StringProperty("Frequency"),
        frequencyProperty,
        AC_FREQUENCY_RANGE_HZ,
        new StringProperty("{{value}} Hz"),
        { logarithmic: true },
      );

      frequencyProperty.value = 4;
      frequencyProperty.reset();
      expect(frequencyProperty.value).toBeCloseTo(1, 9);

      control.dispose();
    });

    it("falls back to a linear slider when the range reaches zero", () => {
      // log₁₀(0) is undefined, so a range starting at zero has to stay linear.
      const amplitudeProperty = new NumberProperty(5, { range: new Range(0, 10) });
      const control = new ACPhasorNumberControl(
        new StringProperty("Amplitude"),
        amplitudeProperty,
        new Range(0, 10),
        new StringProperty("{{value}} V"),
        { decimalPlaces: 1, logarithmic: true },
      );

      amplitudeProperty.value = 0;
      expect(amplitudeProperty.value).toBe(0);

      control.dispose();
    });
  });

  describe("arrow buttons", () => {
    /** The control's [decrement, increment] buttons. */
    function arrowButtons(control: ACPhasorNumberControl): ArrowButton[] {
      const buttons: ArrowButton[] = [];
      const visit = (node: Node): void => {
        if (node instanceof ArrowButton) {
          buttons.push(node);
        }
        node.children.forEach(visit);
      };
      visit(control);
      return buttons.sort((a, b) => a.globalBounds.minX - b.globalBounds.minX);
    }

    function press(control: ACPhasorNumberControl, direction: "less" | "more"): void {
      const button = arrowButtons(control)[direction === "less" ? 0 : 1];
      if (!button) {
        throw new Error("missing arrow button");
      }
      button.pdomClick();
    }

    /** The number in the readout, as text, without its bidi embedding marks. */
    function shown(control: ACPhasorNumberControl): string {
      let text = "";
      const visit = (node: Node): void => {
        if (node instanceof NumberDisplay) {
          text = node.valueStringProperty.value.replace(/[\u202a\u202c]/g, "");
        }
        node.children.forEach(visit);
      };
      visit(control);
      return text;
    }

    it.each([
      ["R", RESISTANCE_RANGE_OHMS, 10, 0, 11],
      ["L", INDUCTANCE_RANGE_H, 1, 1, 1.1],
      ["C", CAPACITANCE_RANGE_F, 1, 1, 1.1],
      ["V", AC_AMPLITUDE_RANGE_V, 5, 1, 5.1],
    ] as const)("step %s by one displayed unit, and back", (_name, range, start, decimalPlaces, next) => {
      const property = new NumberProperty(start, { range: range });
      const control = new ACPhasorNumberControl(
        new StringProperty("Value"),
        property,
        range,
        new StringProperty("{{value}}"),
        { decimalPlaces: decimalPlaces },
      );
      press(control, "more");
      expect(property.value).toBe(next);
      expect(Number(shown(control))).toBe(property.value);
      press(control, "less");
      expect(property.value).toBe(start);
      control.dispose();
    });

    function createFrequencyControl(
      frequencyProperty: NumberProperty,
      snapValueProperty: Property<number> | null = null,
    ): ACPhasorNumberControl {
      return new ACPhasorNumberControl(
        new StringProperty("Frequency"),
        frequencyProperty,
        AC_FREQUENCY_RANGE_HZ,
        new StringProperty("{{value}}"),
        { logarithmic: true, snapValueProperty: snapValueProperty },
      );
    }

    it("show exactly the frequency they store, all the way along the range", () => {
      const frequencyProperty = new NumberProperty(1, { range: AC_FREQUENCY_RANGE_HZ });
      const control = createFrequencyControl(frequencyProperty);
      press(control, "more");
      press(control, "less");
      expect(frequencyProperty.value).toBe(1);

      for (const direction of ["less", "more"] as const) {
        const end = direction === "less" ? AC_FREQUENCY_RANGE_HZ.min : AC_FREQUENCY_RANGE_HZ.max;
        let previous = "";
        for (let i = 0; i < 110 && frequencyProperty.value !== end; i++) {
          press(control, direction);
          expect(Number(shown(control))).toBe(frequencyProperty.value);
          expect(shown(control)).not.toBe(previous);
          previous = shown(control);
        }
        expect(frequencyProperty.value).toBe(end);
      }
      control.dispose();
    });

    it("land on the snap value exactly, and can leave it either way", () => {
      const frequencyProperty = new NumberProperty(1, { range: AC_FREQUENCY_RANGE_HZ });
      const resonance = 1 / (2 * Math.PI);
      const control = createFrequencyControl(frequencyProperty, new Property(resonance));
      for (let i = 0; i < 100 && frequencyProperty.value > resonance; i++) {
        press(control, "less");
      }
      expect(frequencyProperty.value).toBe(resonance);
      expect(shown(control)).toBe("0.159");
      press(control, "more");
      expect(frequencyProperty.value).toBeGreaterThan(resonance);
      press(control, "less");
      expect(frequencyProperty.value).toBe(resonance);
      press(control, "less");
      expect(frequencyProperty.value).toBeLessThan(resonance);
      control.dispose();
    });

    it("reach resonance everywhere in the R–L–C ranges, low Q and high", () => {
      for (const [resistance, inductance, capacitance] of [
        [10, 1, 1],
        [100, 0.1, 10],
        [1, 10, 0.1],
        [1, 2.5, 0.1],
        [1, 5, 0.2],
        [1, 10, 10],
        [1, 0.1, 0.1],
      ] as const) {
        const circuit = new RlcCircuitModel({ resistance, inductance, capacitance });
        const { frequencyProperty } = circuit.source;
        const control = new ACPhasorNumberControl(
          new StringProperty("Frequency"),
          frequencyProperty,
          AC_FREQUENCY_RANGE_HZ,
          new StringProperty("{{value}}"),
          { logarithmic: true, snapValueProperty: circuit.resonantFrequencyProperty },
        );
        const direction = frequencyProperty.value > circuit.resonantFrequencyProperty.value ? "less" : "more";
        let hits = 0;
        for (let i = 0; i < 110; i++) {
          press(control, direction);
          hits += circuit.isAtResonanceProperty.value ? 1 : 0;
        }
        expect(hits).toBe(1);
        control.dispose();
        circuit.dispose();
      }
    });
  });
});
