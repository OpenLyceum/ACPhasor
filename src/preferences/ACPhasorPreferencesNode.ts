/**
 * ACPhasorPreferencesNode.ts
 *
 * Custom preferences UI shown in Preferences → Simulation. Controls are bound
 * to ACPhasorPreferencesModel Properties (whose initial values come from
 * acPhasorQueryParameters).
 */

import { Text, VBox } from "scenerystack/scenery";
import { PhetFont } from "scenerystack/scenery-phet";
import { Checkbox } from "scenerystack/sun";
import type { Tandem } from "scenerystack/tandem";
import ACPhasorColors from "../ACPhasorColors.js";
import ACPhasorNamespace from "../ACPhasorNamespace.js";
import { StringManager } from "../i18n/StringManager.js";
import type { ACPhasorPreferencesModel } from "./ACPhasorPreferencesModel.js";

/** Preferences dialog content sits on a light background regardless of color profile. */
const PREFERENCES_TEXT_FILL = ACPhasorColors.controlSurfaceTextColorProperty;

export class ACPhasorPreferencesNode extends VBox {
  public constructor(preferencesModel: ACPhasorPreferencesModel, tandem?: Tandem) {
    const prefStrings = StringManager.getInstance().getPreferences();

    const header = new Text(prefStrings.titleStringProperty, {
      font: new PhetFont({ size: 18, weight: "bold" }),
      fill: PREFERENCES_TEXT_FILL,
    });

    const showProjectionsCheckbox = new Checkbox(
      preferencesModel.showProjectionsProperty,
      new Text(prefStrings.showProjectionsStringProperty, {
        font: new PhetFont(14),
        fill: PREFERENCES_TEXT_FILL,
      }),
      {
        checkboxColor: PREFERENCES_TEXT_FILL,
        checkboxColorBackground: ACPhasorColors.controlSurfaceColorProperty,
        spacing: 8,
        ...(tandem && { tandem: tandem.createTandem("showProjectionsCheckbox") }),
      },
    );

    super({
      align: "left",
      spacing: 12,
      children: [header, showProjectionsCheckbox],
    });
  }
}

ACPhasorNamespace.register("ACPhasorPreferencesNode", ACPhasorPreferencesNode);
