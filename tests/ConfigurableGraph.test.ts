/**
 * ConfigurableGraph.test.ts
 *
 * The graph's behaviour under a student's hands: zoom and pan buttons that hold,
 * a curve that survives idle frames and fills the plot, drags that follow the
 * pointer in a scaled window, and a reset that puts everything back.
 */

import { Property } from "scenerystack/axon";
import type { ChartTransform } from "scenerystack/bamboo";
import { Vector2 } from "scenerystack/dot";
import { DragListener, type Node, type SceneryEvent, Node as SceneryNode } from "scenerystack/scenery";
import { beforeEach, describe, expect, it } from "vitest";
import { ConfigurableGraph } from "../src/common/view/graph/ConfigurableGraph.js";
import type { GraphDataManager } from "../src/common/view/graph/GraphDataManager.js";
import type { GraphInteractionHandler } from "../src/common/view/graph/GraphInteractionHandler.js";
import type { PlottableProperty } from "../src/common/view/graph/PlottableProperty.js";

/** Window pixels per sim unit, as in a window larger than the layout. */
const SCALE = 1.5;

type GraphInternals = {
  chartTransform: ChartTransform;
  dataManager: GraphDataManager;
  interactionHandler: GraphInteractionHandler;
  headerBar: Node;
  chartRectangle: Node;
  xAxisInteractionRegion: Node;
  yAxisInteractionRegion: Node;
  xTickLabelSet: Node;
  graphWidth: number;
  graphHeight: number;
};

let xProperty: Property<number>;
let yProperty: Property<number>;
let graph: ConfigurableGraph;
let internals: GraphInternals;

beforeEach(() => {
  xProperty = new Property(1);
  yProperty = new Property(0.2);
  const x: PlottableProperty = { name: "Frequency", property: xProperty, unit: "Hz" };
  const y: PlottableProperty = { name: "Current", property: yProperty, unit: "A" };
  graph = new ConfigurableGraph([x, y], x, y, 600, 95, new SceneryNode());
  internals = graph as unknown as GraphInternals;
  graph.getGraphVisibleProperty().value = true;
  graph.translation = new Vector2(120, 400);
  // The sim root is scaled to fit the window.
  new SceneryNode({ children: [graph] }).setScaleMagnitude(SCALE);
});

function sample(x: number, y: number): void {
  xProperty.value = x;
  yProperty.value = y;
  graph.addDataPoint();
}

function ranges(): number[] {
  const { modelXRange, modelYRange } = internals.chartTransform;
  return [modelXRange.min, modelXRange.max, modelYRange.min, modelYRange.max];
}

function expectRanges(expected: number[]): void {
  ranges().forEach((value, index) => {
    expect(value).toBeCloseTo(expected[index] ?? Number.NaN, 9);
  });
}

/** Drag a node's DragListener through a list of window-pixel offsets, then release. */
function drag(node: Node, ...offsets: Vector2[]): void {
  // The plot's RichDragListener keeps its pointer half in `dragListener`.
  const listener = node.inputListeners
    .map((candidate) => (candidate as { dragListener?: unknown }).dragListener ?? candidate)
    .find((candidate) => candidate instanceof DragListener);
  if (!listener) {
    throw new Error("the node has no DragListener");
  }
  const callbacks = listener as unknown as {
    _start: (event: SceneryEvent) => void;
    _dragListener: (event: SceneryEvent) => void;
    _end: () => void;
  };
  const start = new Vector2(300, 300);
  const at = (offset: Vector2): SceneryEvent => ({ pointer: { point: start.plus(offset) } }) as unknown as SceneryEvent;
  callbacks._start(at(Vector2.ZERO));
  for (const offset of offsets) {
    callbacks._dragListener(at(offset));
  }
  callbacks._end();
}

describe("zoom and pan buttons", () => {
  beforeEach(() => {
    sample(1, 0.2);
    sample(2, 0.4);
  });

  it.each([
    ["zoomIn", (handler: GraphInteractionHandler) => handler.zoomIn()],
    ["zoomOut", (handler: GraphInteractionHandler) => handler.zoomOut()],
    ["pan left", (handler: GraphInteractionHandler) => handler.pan("left")],
    ["pan up", (handler: GraphInteractionHandler) => handler.pan("up")],
  ] as const)("%s survives the next sample", (_name, act) => {
    const auto = ranges();
    act(internals.interactionHandler);
    const chosen = ranges();
    expect(chosen).not.toEqual(auto);
    sample(3, 0.5);
    expectRanges(chosen);
  });
});

describe("sampling and scaling", () => {
  it("ignores repeats, so idle frames cannot push the curve out", () => {
    sample(1, 0.2);
    sample(2, 0.4);
    const before = ranges();
    for (let i = 0; i < 2500; i++) {
      graph.addDataPoint();
    }
    expect(internals.dataManager.getDataPointCount()).toBe(2);
    expectRanges(before);
  });

  it.each([
    [0.15, 0.5],
    [0.048, 0.05],
    [100, 9000],
  ])("fills most of the plot with data from %s to %s", (low, high) => {
    sample(1, low);
    sample(2, high);
    const span = internals.chartTransform.modelYRange.getLength();
    expect((high - low) / span).toBeCloseTo(1 / 1.2, 6);
  });

  it.each([0, 5, -300, 1e-16])("centres constant data at %s in a finite range", (value) => {
    sample(1, value);
    sample(2, value);
    const range = internals.chartTransform.modelYRange;
    expect(range.getLength()).toBeGreaterThan(0.1);
    expect(range.getCenter()).toBeCloseTo(value, 9);
  });

  it("labels closely spaced ticks distinctly", () => {
    sample(0.048, 1);
    sample(0.05, 2);
    const labels = internals.xTickLabelSet.children.map((child) => (child as unknown as { string: string }).string);
    expect(labels.length).toBeGreaterThan(2);
    expect(new Set(labels).size).toBe(labels.length);
  });
});

describe("dragging in a scaled window", () => {
  it("moves with the pointer when dragged by its header", () => {
    drag(internals.headerBar, new Vector2(40, -10), new Vector2(150, -120));
    expect(graph.x).toBeCloseTo(120 + 150 / SCALE);
    expect(graph.y).toBeCloseTo(400 - 120 / SCALE);
  });

  it("keeps the grabbed point of the plot under the pointer", () => {
    const [xMin = 0, xMax = 0] = ranges();
    drag(internals.chartRectangle, new Vector2(30, 0), new Vector2(60, 0), new Vector2(90, 0));
    const shift = ((90 / SCALE) * (xMax - xMin)) / 600;
    expect(internals.chartTransform.modelXRange.min).toBeCloseTo(xMin - shift);
  });

  it("pans by the pointer's travel along the axis strips", () => {
    const [xMin = 0, xMax = 0, yMin = 0, yMax = 0] = ranges();
    drag(internals.xAxisInteractionRegion, new Vector2(90, 0));
    drag(internals.yAxisInteractionRegion, new Vector2(0, 30));
    expect(internals.chartTransform.modelXRange.min).toBeCloseTo(xMin - ((90 / SCALE) * (xMax - xMin)) / 600);
    expect(internals.chartTransform.modelYRange.min).toBeCloseTo(yMin + ((30 / SCALE) * (yMax - yMin)) / 95);
  });

  // Each handle, dragged outward by (90, 60) window px, with the position it leaves the graph at.
  it.each([
    ["top-left", 0, new Vector2(-90, -60), new Vector2(60, 360)],
    ["top-right", 1, new Vector2(90, -60), new Vector2(120, 360)],
    ["bottom-left", 2, new Vector2(-90, 60), new Vector2(60, 400)],
    ["bottom-right", 3, new Vector2(90, 60), new Vector2(120, 400)],
  ] as const)("resizes from the %s corner, and reset() restores it", (_name, index, offset, position) => {
    const handle = internals.interactionHandler.getResizeHandles()[index];
    if (!handle) {
      throw new Error("missing handle");
    }
    drag(handle, offset);
    expect(internals.graphWidth).toBeCloseTo(660);
    expect(internals.graphHeight).toBeCloseTo(135);
    expect(graph.x).toBeCloseTo(position.x);
    expect(graph.y).toBeCloseTo(position.y);

    graph.reset();
    expect(internals.graphWidth).toBe(600);
    expect(internals.graphHeight).toBe(95);
    expect(graph.x).toBe(120);
    expect(graph.y).toBe(400);
  });
});
