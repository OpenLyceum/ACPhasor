/**
 * ACPhasorNumberControl.ts
 *
 * A pre-themed {@link NumberControl} for the sim's dark panels: the title reads
 * in the panel text color, the value badge sits on the light control surface,
 * and the value is formatted with a units pattern (e.g. "{{value}} Ω"). Use it
 * for every slider-with-readout so styling stays consistent.
 *
 * ── Logarithmic sliders ───────────────────────────────────────────────────────
 *
 * `logarithmic: true` puts the *slider* in log space while the model Property and
 * the readout stay in real units. Use it wherever a range spans more than about a
 * decade: the source frequency runs from 0.015 Hz to 5 Hz, and on a linear track
 * the whole sub-hertz region — which is where every resonance in this sim lives —
 * would be squeezed into the first fifth of the travel. In log space each step of
 * the slider is a constant *ratio*, so the bottom of the range gets as much room
 * as the top.
 *
 * ── What is shown is what is stored ───────────────────────────────────────────
 *
 * The controls only ever write values that the readout shows in full: a linear
 * control steps by one unit of its last displayed decimal, and a logarithmic one
 * rounds to {@link SIGNIFICANT_FIGURES}. The one exception is a
 * `snapValueProperty`, which is written exactly.
 *
 * ── Usage ─────────────────────────────────────────────────────────────────────
 *
 *   const control = new ACPhasorNumberControl(
 *     labels.resistanceStringProperty,
 *     model.resistanceProperty,
 *     RESISTANCE_RANGE_OHMS,
 *     labels.ohmsPatternStringProperty,
 *     { decimalPlaces: 0, accessibleName: a11y.controls.resistanceStringProperty },
 *   );
 */

import { NumberProperty, type PhetioProperty, type TReadOnlyProperty } from "scenerystack/axon";
import { Range, toFixed, toFixedNumber } from "scenerystack/dot";
import { combineOptions, optionize } from "scenerystack/phet-core";
import { StringUtils } from "scenerystack/phetcommon";
import { NumberControl, type NumberControlOptions } from "scenerystack/scenery-phet";
import ACPhasorColors from "../../ACPhasorColors.js";
import { FLAT_RECTANGULAR_BUTTON_OPTIONS } from "../ACPhasorButtonOptions.js";
import { CAPTION_FONT } from "../ACPhasorFonts.js";

type ACPhasorNumberControlSelfOptions = {
  /**
   * Digits after the decimal point in a linear control's readout (default 1),
   * which also sets its step. A logarithmic control shows significant figures.
   */
  decimalPlaces?: number;
  /**
   * Drive the slider by log₁₀ of the value rather than the value itself, so the
   * track is divided by ratio instead of by difference. The bound Property and
   * the readout are unaffected — they stay in real units.
   *
   * Requires a strictly positive range.
   */
  logarithmic?: boolean;
  /**
   * A value a logarithmic control lands on exactly when it comes within half a
   * step, such as a resonant frequency that no step would otherwise hit. Half a
   * step is the widest catch that a single step can still leave.
   */
  snapValueProperty?: TReadOnlyProperty<number> | null;
};

export type ACPhasorNumberControlOptions = ACPhasorNumberControlSelfOptions & NumberControlOptions;

/** Significant figures a logarithmic control stores and shows. */
const SIGNIFICANT_FIGURES = 3;

/** Steps across the track of a logarithmic control. */
const LOGARITHMIC_STEPS = 100;

export class ACPhasorNumberControl extends NumberControl {
  /** The log-space Property backing the slider, or null for a linear control. */
  private readonly logProperty: NumberProperty | null;
  private readonly detachLogBridge: (() => void) | null;

  public constructor(
    title: TReadOnlyProperty<string>,
    numberProperty: PhetioProperty<number>,
    range: Range,
    valuePattern: TReadOnlyProperty<string>,
    providedOptions?: ACPhasorNumberControlOptions,
  ) {
    const options = optionize<ACPhasorNumberControlOptions, ACPhasorNumberControlSelfOptions, NumberControlOptions>()(
      {
        decimalPlaces: 1,
        logarithmic: false,
        snapValueProperty: null,
      },
      providedOptions,
    );
    const { decimalPlaces, logarithmic, snapValueProperty, ...controlOptions } = options;

    const useLog = logarithmic && range.min > 0;
    const sliderRange = useLog ? new Range(Math.log10(range.min), Math.log10(range.max)) : range;
    const delta =
      controlOptions.delta ??
      (useLog ? sliderRange.getLength() / LOGARITHMIC_STEPS : toFixedNumber(10 ** -decimalPlaces, decimalPlaces));

    // In log space the control is bound to an intermediate Property; the display
    // has to undo the mapping, which rules out valuePattern/decimalPlaces (they
    // are mutually exclusive with numberFormatter) and means filling the pattern
    // by hand.
    const numberDisplayOptions = useLog
      ? {
          numberFormatter: (logValue: number): string =>
            StringUtils.fillIn(valuePattern.value, {
              value: formatSignificant(10 ** logValue),
            }),
          numberFormatterDependencies: [valuePattern],
        }
      : { valuePattern, decimalPlaces };

    let sliderProperty: PhetioProperty<number> = numberProperty;
    let logProperty: NumberProperty | null = null;
    if (useLog) {
      logProperty = new NumberProperty(clampToRange(Math.log10(numberProperty.value), sliderRange), {
        range: sliderRange,
        // toModel below writes the stored value's log back into it.
        reentrant: true,
      });
      sliderProperty = logProperty;
    }

    super(
      title,
      sliderProperty,
      sliderRange,
      combineOptions<NumberControlOptions>(
        {
          delta,
          titleNodeOptions: {
            font: CAPTION_FONT,
            fill: ACPhasorColors.textColorProperty,
            maxWidth: 140,
          },
          numberDisplayOptions: {
            ...numberDisplayOptions,
            textOptions: {
              font: CAPTION_FONT,
              fill: ACPhasorColors.controlSurfaceTextColorProperty,
            },
            backgroundFill: ACPhasorColors.controlSurfaceColorProperty,
            backgroundStroke: ACPhasorColors.panelBorderColorProperty,
          },
          sliderOptions: {
            trackFillEnabled: ACPhasorColors.accentColorProperty,
            thumbFill: ACPhasorColors.accentColorProperty,
          },
          arrowButtonOptions: FLAT_RECTANGULAR_BUTTON_OPTIONS,
        },
        controlOptions,
      ),
    );

    this.logProperty = logProperty;
    this.detachLogBridge = null;

    if (logProperty) {
      // Keep the two Properties in step in both directions: the slider writes
      // through to the model, and a model change from anywhere else — reset, a
      // linked control — moves the slider. The guard keeps the round trip from
      // ping-ponging, and matters here because 10^log10(x) is not exactly x.
      let syncing = false;
      const fromModel = (value: number): void => {
        if (syncing || !(value > 0)) {
          return;
        }
        syncing = true;
        logProperty.value = clampToRange(Math.log10(value), sliderRange);
        syncing = false;
      };
      const toModel = (logValue: number): void => {
        if (syncing) {
          return;
        }
        const snapValue = snapValueProperty?.value ?? 0;
        const isSnapped = range.contains(snapValue) && Math.abs(logValue - Math.log10(snapValue)) < delta / 2;
        const value = isSnapped ? snapValue : clampToRange(roundToSignificant(10 ** logValue), range);
        syncing = true;
        numberProperty.value = value;
        // Move the slider onto the value actually stored, so that the readout and
        // the next step both start from it.
        logProperty.value = clampToRange(Math.log10(value), sliderRange);
        syncing = false;
      };
      numberProperty.link(fromModel);
      // Lazy: building a control must not round the value the model starts with.
      logProperty.lazyLink(toModel);
      this.detachLogBridge = () => {
        numberProperty.unlink(fromModel);
        logProperty.unlink(toModel);
      };
    }
  }

  public override dispose(): void {
    this.detachLogBridge?.();
    this.logProperty?.dispose();
    super.dispose();
  }
}

/** Clamp a value into a range, so float round-trips never trip range validation. */
function clampToRange(value: number, range: Range): number {
  return Math.max(range.min, Math.min(range.max, value));
}

/** Decimal places that show a positive value to {@link SIGNIFICANT_FIGURES}. */
function significantDecimals(value: number): number {
  return Math.max(0, SIGNIFICANT_FIGURES - 1 - Math.floor(Math.log10(value)));
}

function roundToSignificant(value: number): number {
  return toFixedNumber(value, significantDecimals(value));
}

/** "0.0261", "0.159", "1.06": rounded first, so 0.9996 reads "1.00" and not "1.000". */
function formatSignificant(value: number): string {
  const rounded = roundToSignificant(value);
  return toFixed(rounded, significantDecimals(rounded));
}
