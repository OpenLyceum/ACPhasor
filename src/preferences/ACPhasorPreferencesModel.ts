/**
 * ACPhasorPreferencesModel.ts
 *
 * Model for the simulation-specific preferences shown in Preferences →
 * Simulation. Each preference Property takes its initial value from the
 * corresponding query parameter in acPhasorQueryParameters.
 *
 * The sim's one preference is whether the Intro screen's phasor clock draws the
 * dashed projection from each phasor tip onto the real axis.
 */

import { BooleanProperty } from "scenerystack/axon";
import type { Tandem } from "scenerystack/tandem";
import ACPhasorNamespace from "../ACPhasorNamespace.js";
import acPhasorQueryParameters from "./acPhasorQueryParameters.js";

export class ACPhasorPreferencesModel {
  /** Whether the phasor clock projects each phasor tip onto the real axis. */
  public readonly showProjectionsProperty: BooleanProperty;

  public constructor(tandem?: Tandem) {
    this.showProjectionsProperty = new BooleanProperty(
      acPhasorQueryParameters.showProjections,
      tandem ? { tandem: tandem.createTandem("showProjectionsProperty") } : undefined,
    );
  }

  public reset(): void {
    this.showProjectionsProperty.reset();
  }
}

ACPhasorNamespace.register("ACPhasorPreferencesModel", ACPhasorPreferencesModel);
