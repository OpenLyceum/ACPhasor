/**
 * acPhasorQueryParameters.ts
 *
 * Sim-specific startup query parameters. This is the single place where every
 * sim-specific query parameter is declared and documented. Public-facing
 * parameters (intended for end users / sharing links) must set `public: true`.
 *
 * ── How to add a query parameter ──────────────────────────────────────────────
 * 1. Add an entry below with a `type`, `defaultValue`, and (if user-facing)
 *    `public: true`. Add `isValidValue` to bound numeric ranges.
 * 2. If it should also be user-editable at runtime, surface it as a preference
 *    in ACPhasorPreferencesModel (initialize that Property from this query parameter).
 *
 * Usage: append e.g. `?showProjections=false&tipToTail=false` to the sim URL.
 */

import { logGlobal } from "scenerystack/phet-core";
import { QueryStringMachine } from "scenerystack/query-string-machine";
import ACPhasorNamespace from "../ACPhasorNamespace.js";

const acPhasorQueryParameters = QueryStringMachine.getAll({
  /**
   * Whether the Intro screen's phasor clock drops a dashed line from the tip of
   * each phasor onto the real axis. On by default: the foot of that line is the
   * instantaneous value the scope is plotting, which is the bridge between a
   * rotating arrow and a sinusoid. Turn it off for a cleaner dial once students
   * read the projection without help, or to ask them to sketch it themselves.
   * Also editable in Preferences → Simulation.
   */
  showProjections: {
    type: "boolean",
    defaultValue: true,
    public: true,
  },

  /**
   * Initial state of the Series RLC screen's "Tip to tail" checkbox, and the
   * state Reset All returns it to. On by default, so the voltage and impedance
   * triangles open closed (V_R + V_L + V_C = V). Set it to false to open on the
   * common-origin view, e.g. for a lesson that starts from the three separate
   * voltages and asks students to add them. Startup-only: the checkbox in the
   * play area is the runtime control.
   */
  tipToTail: {
    type: "boolean",
    defaultValue: true,
    public: true,
  },
});

ACPhasorNamespace.register("acPhasorQueryParameters", acPhasorQueryParameters);

// Log query parameters (for the console / PhET-iO).
logGlobal("phet.chipper.queryParameters");

export default acPhasorQueryParameters;
