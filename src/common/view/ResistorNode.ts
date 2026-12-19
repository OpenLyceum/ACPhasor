/**
 * ResistorNode.ts
 *
 * A pictorial axial resistor: a ceramic body with a specular highlight, metal
 * end caps, and color bands. When a resistance Property is supplied the bands
 * are the real EIA color code for that value (two significant digits plus a
 * decade multiplier, closed by a gold tolerance band), so dragging the
 * resistance control repaints the part the way swapping a real resistor would.
 *
 * {@link setDissipationFraction} adds the one thing the inductor and capacitor
 * never do: a heat glow that follows p(t) = i²R. It peaks twice per cycle and
 * never goes negative, so a resistor visibly *spends* energy while the other two
 * are visibly storing and returning it.
 *
 * ── Usage ─────────────────────────────────────────────────────────────────────
 *
 *   const resistor = new ResistorNode( { resistanceProperty: model.resistanceProperty } );
 *   resistor.setDissipationFraction( 0.7 );   // 70% of peak power right now
 */

import type { TReadOnlyProperty } from "scenerystack/axon";
import { roundSymmetric } from "scenerystack/dot";
import { Shape } from "scenerystack/kite";
import { type EmptySelfOptions, optionize } from "scenerystack/phet-core";
import { Node, Path, Rectangle, type TColor, Text } from "scenerystack/scenery";
import ACPhasorColors from "../../ACPhasorColors.js";
import { StringManager } from "../../i18n/StringManager.js";
import { ELEMENT_SYMBOL_FONT } from "../ACPhasorFonts.js";
import { CircuitElementNode } from "./CircuitElementNode.js";

type ResistorNodeSelfOptions = {
  /** Length of the ceramic body in pixels. */
  bodyLength?: number;
  /** Diameter of the ceramic body in pixels. */
  bodyDiameter?: number;
  /**
   * Distance from the center to each terminal. When it exceeds the body, the
   * part grows metal leads to reach it — this is how every element in a slot
   * ends up with the same footprint.
   */
  terminalHalfWidth?: number | null;
  /** Resistance in ohms; when given, the color bands encode this value. */
  resistanceProperty?: TReadOnlyProperty<number> | null;
};

export type ResistorNodeOptions = ResistorNodeSelfOptions;

/** EIA band colors for digits 0–9, from the sim color profile. */
const DIGIT_BAND_COLORS = [
  ACPhasorColors.resistorDigit0ColorProperty,
  ACPhasorColors.resistorDigit1ColorProperty,
  ACPhasorColors.resistorDigit2ColorProperty,
  ACPhasorColors.resistorDigit3ColorProperty,
  ACPhasorColors.resistorDigit4ColorProperty,
  ACPhasorColors.resistorDigit5ColorProperty,
  ACPhasorColors.resistorDigit6ColorProperty,
  ACPhasorColors.resistorDigit7ColorProperty,
  ACPhasorColors.resistorDigit8ColorProperty,
  ACPhasorColors.resistorDigit9ColorProperty,
] as const;

const GOLD_BAND_COLOR = ACPhasorColors.resistorGoldBandColorProperty;
const SILVER_BAND_COLOR = ACPhasorColors.resistorSilverBandColorProperty;

/** The color for one digit band, defensive against out-of-range input. */
function digitColor(digit: number): (typeof DIGIT_BAND_COLORS)[number] {
  return DIGIT_BAND_COLORS[Math.max(0, Math.min(9, digit))] ?? DIGIT_BAND_COLORS[0];
}

/** The multiplier band color for 10^exponent (gold/silver for negative decades). */
function multiplierColor(
  exponent: number,
): (typeof DIGIT_BAND_COLORS)[number] | typeof GOLD_BAND_COLOR | typeof SILVER_BAND_COLOR {
  if (exponent === -1) {
    return GOLD_BAND_COLOR;
  }
  if (exponent <= -2) {
    return SILVER_BAND_COLOR;
  }
  return digitColor(exponent);
}

/**
 * The three value bands for a resistance: two significant digits and the decade
 * multiplier, e.g. 47 Ω → yellow, violet, black.
 */
type BandColor = (typeof DIGIT_BAND_COLORS)[number] | typeof GOLD_BAND_COLOR | typeof SILVER_BAND_COLOR;

function bandColorsFor(resistance: number): [BandColor, BandColor, BandColor] {
  if (!(resistance > 0)) {
    return [digitColor(0), digitColor(0), digitColor(0)];
  }
  const decade = Math.floor(Math.log10(resistance));
  let twoDigits = roundSymmetric(resistance / 10 ** (decade - 1));
  let exponent = decade - 1;
  if (twoDigits >= 100) {
    // Rounding pushed us into the next decade (e.g. 99.6 → 100).
    twoDigits = roundSymmetric(twoDigits / 10);
    exponent += 1;
  }
  return [digitColor(Math.floor(twoDigits / 10)), digitColor(twoDigits % 10), multiplierColor(exponent)];
}

/** Padding of the outer (cool) heat glow beyond the body outline, in pixels. */
const GLOW_PADDING = 10;

/** Padding of the inner (hot) heat glow beyond the body outline, in pixels. */
const HOT_GLOW_PADDING = 3;

export class ResistorNode extends CircuitElementNode {
  public readonly connectionHalfWidth: number;

  private readonly valueBands: Rectangle[] = [];
  private readonly heatGlow: Rectangle;
  private readonly hotGlow: Rectangle;
  /** Releases the caller's resistance Property; undefined when none was given. */
  private unlinkResistance: (() => void) | undefined;

  public constructor(providedOptions?: ResistorNodeOptions) {
    const options = optionize<ResistorNodeOptions, ResistorNodeSelfOptions, EmptySelfOptions>()(
      {
        bodyLength: 56,
        bodyDiameter: 22,
        terminalHalfWidth: null,
        resistanceProperty: null,
      },
      providedOptions,
    );

    super();

    const halfLength = options.bodyLength / 2;
    const halfDiameter = options.bodyDiameter / 2;
    const capLength = 7;
    this.connectionHalfWidth = Math.max(halfLength, options.terminalHalfWidth ?? halfLength);

    // Metal leads out to the terminals, drawn behind the body.
    if (this.connectionHalfWidth > halfLength) {
      this.addChild(
        new Path(
          new Shape()
            .moveTo(-this.connectionHalfWidth, 0)
            .lineTo(-halfLength, 0)
            .moveTo(halfLength, 0)
            .lineTo(this.connectionHalfWidth, 0),
          { stroke: ACPhasorColors.wireColorProperty, lineWidth: 3, lineCap: "round" },
        ),
      );
    }

    // Heat glow behind the body, in two layers that cross-fade: a wide cool halo
    // that comes up first, and a tight hot core that only shows near peak power.
    // Both are drawn at fixed size and only their opacities animate, so the
    // part's footprint is the same cold as it is glowing.
    const createGlow = (padding: number, fill: TColor): Rectangle =>
      new Rectangle(
        -halfLength - padding,
        -halfDiameter - padding,
        options.bodyLength + 2 * padding,
        options.bodyDiameter + 2 * padding,
        {
          cornerRadius: halfDiameter + padding,
          fill: fill,
          opacity: 0,
        },
      );
    this.heatGlow = createGlow(GLOW_PADDING, ACPhasorColors.dissipationGlowColorProperty);
    this.hotGlow = createGlow(HOT_GLOW_PADDING, ACPhasorColors.dissipationGlowHotColorProperty);
    this.addChild(this.heatGlow);
    this.addChild(this.hotGlow);

    const bodyShape = Shape.roundRect(
      -halfLength,
      -halfDiameter,
      options.bodyLength,
      options.bodyDiameter,
      halfDiameter * 0.7,
      halfDiameter * 0.7,
    );

    // Ceramic body.
    this.addChild(
      new Rectangle(-halfLength, -halfDiameter, options.bodyLength, options.bodyDiameter, {
        cornerRadius: halfDiameter * 0.7,
        fill: ACPhasorColors.resistorBodyColorProperty,
        stroke: ACPhasorColors.componentShadeColorProperty,
        lineWidth: 1,
      }),
    );

    // Bands and shading are clipped to the body outline so they follow its curve.
    const bodyDetail = new Node({ clipArea: bodyShape });
    this.addChild(bodyDetail);

    // Metal end caps.
    for (const sign of [-1, 1]) {
      bodyDetail.addChild(
        new Rectangle(sign < 0 ? -halfLength : halfLength - capLength, -halfDiameter, capLength, options.bodyDiameter, {
          fill: ACPhasorColors.coreColorProperty,
        }),
      );
    }

    // Color bands: three value bands toward the left, tolerance band at the right.
    const bandWidth = 6;
    const bandXs = [-halfLength + capLength + 5, -halfLength + capLength + 16, -halfLength + capLength + 27];
    for (const x of bandXs) {
      const band = new Rectangle(x, -halfDiameter, bandWidth, options.bodyDiameter, {
        fill: DIGIT_BAND_COLORS[0],
      });
      this.valueBands.push(band);
      bodyDetail.addChild(band);
    }
    bodyDetail.addChild(
      new Rectangle(halfLength - capLength - 8, -halfDiameter, bandWidth - 1, options.bodyDiameter, {
        fill: GOLD_BAND_COLOR,
      }),
    );

    // Cylindrical shading: a lit stripe near the top, a shadow along the bottom.
    bodyDetail.addChild(
      new Rectangle(-halfLength, -halfDiameter + 2, options.bodyLength, 3, {
        fill: ACPhasorColors.componentHighlightColorProperty,
        opacity: 0.45,
      }),
    );
    bodyDetail.addChild(
      new Rectangle(-halfLength, halfDiameter - 4, options.bodyLength, 4, {
        fill: ACPhasorColors.componentShadeColorProperty,
        opacity: 0.4,
      }),
    );

    // Letter label above the part.
    this.addChild(
      new Text(StringManager.getInstance().getLabelStrings().resistorSymbolStringProperty, {
        font: ELEMENT_SYMBOL_FONT,
        fill: ACPhasorColors.resistorColorProperty,
        centerX: 0,
        bottom: -halfDiameter - 6,
      }),
    );

    if (options.resistanceProperty) {
      const resistanceProperty = options.resistanceProperty;
      const bandListener = (resistance: number): void => {
        const colors = bandColorsFor(resistance);
        this.valueBands.forEach((band, index) => {
          band.fill = colors[index] ?? DIGIT_BAND_COLORS[0];
        });
      };
      resistanceProperty.link(bandListener);
      this.unlinkResistance = () => resistanceProperty.unlink(bandListener);
    }
  }

  /**
   * Show the power the resistor is dissipating right now, as a fraction of its
   * peak: 0 leaves the part cold, 1 gives it the full heat glow. Power is never
   * negative, so this argument is unsigned.
   *
   * The two glow layers come up on different schedules, so the part runs from
   * cold through dull red to orange-hot rather than merely getting more opaque:
   * the wide halo rises across the whole range, while the hot core stays dark
   * until the top third of it.
   */
  public setDissipationFraction(fraction: number): void {
    const clamped = Math.max(0, Math.min(1, fraction));
    this.heatGlow.opacity = 0.55 * clamped;
    // Squared above its threshold, so the hot core arrives late and quickly —
    // the way something actually starts to glow.
    const hot = Math.max(0, (clamped - 0.35) / 0.65);
    this.hotGlow.opacity = 0.7 * hot * hot;
  }

  /** Let go of the resistance Property, which belongs to a longer-lived model. */
  public override dispose(): void {
    this.unlinkResistance?.();
    this.unlinkResistance = undefined;
    super.dispose();
  }
}
