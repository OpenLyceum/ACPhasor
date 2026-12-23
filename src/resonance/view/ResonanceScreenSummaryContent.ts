/**
 * ResonanceScreenSummaryContent.ts
 *
 * Accessible screen summary for the Resonance & frequency-sweep screen. The
 * current-details sentence is live: it reports which side of the resonant peak
 * the drive frequency is presently on, which is what the marker on the curve
 * shows sighted users.
 */
import { DerivedProperty, type ReadOnlyProperty } from "scenerystack/axon";
import { ScreenSummaryContent } from "scenerystack/sim";
import { StringManager } from "../../i18n/StringManager.js";
import type { ResonanceModel } from "../model/ResonanceModel.js";

export class ResonanceScreenSummaryContent extends ScreenSummaryContent {
  /** Live current-details sentence; derived here, so disposed here. */
  private readonly currentDetailsProperty: ReadOnlyProperty<string>;

  public constructor(model: ResonanceModel) {
    const a11y = StringManager.getInstance().getResonanceA11yStrings();

    // Uses the model's own resonance test, as the "at resonance" badge does, so the
    // sentence and the badge can never disagree about where the peak is.
    const currentDetailsProperty = new DerivedProperty(
      [
        model.phaseProperty,
        model.isAtResonanceProperty,
        a11y.currentDetails.belowStringProperty,
        a11y.currentDetails.aboveStringProperty,
        a11y.currentDetails.atStringProperty,
      ],
      (phase, isAtResonance, below, above, at) => {
        if (isAtResonance) {
          return at;
        }
        // arg Z > 0 is inductive, which happens above the resonant frequency.
        return phase > 0 ? above : below;
      },
    );

    super({
      playAreaContent: a11y.screenSummary.playAreaStringProperty,
      controlAreaContent: a11y.screenSummary.controlAreaStringProperty,
      currentDetailsContent: currentDetailsProperty,
      interactionHintContent: a11y.screenSummary.interactionHintStringProperty,
    });
    this.currentDetailsProperty = currentDetailsProperty;
  }

  public override dispose(): void {
    this.currentDetailsProperty.dispose();
    super.dispose();
  }
}
