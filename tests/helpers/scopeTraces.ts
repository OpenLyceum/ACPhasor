/**
 * scopeTraces.ts
 *
 * Reads what a WaveformNode has actually drawn, so a test can compare the dots
 * and curves on screen with each other and with the model.
 */

import type { ChartTransform, LinePlot } from "scenerystack/bamboo";
import { Vector2 } from "scenerystack/dot";
import type { Circle } from "scenerystack/scenery";
import { expect } from "vitest";
import type { WaveformNode } from "../../src/common/view/WaveformNode.js";

type DrawnTrace = {
  linePlot: LinePlot;
  cursorDot: Circle;
  axis: { chartTransform: ChartTransform };
};

export function scopeTraces(scope: WaveformNode): DrawnTrace[] {
  return (scope as unknown as { traces: DrawnTrace[] }).traces;
}

function drawnPoints(trace: DrawnTrace): Vector2[] {
  return trace.linePlot.dataSet.filter((point): point is Vector2 => point instanceof Vector2);
}

/** Height of the drawn curve at a time, interpolated between its samples. */
function curveValueAt(trace: DrawnTrace, time: number): number {
  const points = drawnPoints(trace);
  const index = Math.max(
    1,
    points.findIndex((point) => point.x >= time),
  );
  const [left, right] = [points[index - 1], points[index]];
  if (!(left && right)) {
    throw new Error("time is outside the drawn curve");
  }
  return left.y + ((right.y - left.y) * (time - left.x)) / (right.x - left.x);
}

/** Every playhead dot sits on its own curve, to within half a view pixel. */
export function expectDotsOnCurves(scope: WaveformNode): void {
  for (const trace of scopeTraces(scope)) {
    const transform = trace.axis.chartTransform;
    const dot = transform.viewToModelPosition(trace.cursorDot.center);
    const curveY = transform.modelToViewY(curveValueAt(trace, dot.x));
    expect(Math.abs(curveY - trace.cursorDot.centerY)).toBeLessThan(0.5);
  }
}

/** Phase φ of a drawn curve A·cos(ωt + φ), fitted to its samples over whole periods. */
export function drawnPhase(trace: DrawnTrace, angularFrequency: number): number {
  let cosine = 0;
  let sine = 0;
  // The last sample repeats the phase of the first, so leave it out.
  for (const point of drawnPoints(trace).slice(0, -1)) {
    cosine += point.y * Math.cos(angularFrequency * point.x);
    sine -= point.y * Math.sin(angularFrequency * point.x);
  }
  return Math.atan2(sine, cosine);
}
