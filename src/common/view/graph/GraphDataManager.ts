/**
 * Manages data points, axis ranges, and visualization updates for a configurable graph.
 * Handles auto-scaling, tick spacing calculations, and trail point rendering.
 *
 * Ported from Resonance; only the color/namespace imports were remapped to ACPhasor.
 */

import type { ChartTransform, GridLineSet, LinePlot, TickLabelSet, TickMarkSet } from "scenerystack/bamboo";
import { Range, Vector2 } from "scenerystack/dot";
import { Circle, type Node } from "scenerystack/scenery";
import ACPhasorColors from "../../../ACPhasorColors.js";
import ACPhasorNamespace from "../../../ACPhasorNamespace.js";
import { applyChartRescale } from "../axisScale.js";

// Trail dot appearance: the oldest dot in the trail is small and faint, the
// newest large and nearly opaque, so the trail reads as a direction of travel.
const TRAIL_MIN_RADIUS = 3;
const TRAIL_MAX_RADIUS = 5;
const TRAIL_MIN_OPACITY = 0.2;
const TRAIL_MAX_OPACITY = 0.8;

/** Fraction of the data's span (or of a constant's magnitude) left clear on each side. */
const RANGE_PADDING = 0.1;

/** Relative span below which data counts as constant rather than as a curve. */
const CONSTANT_DATA_TOLERANCE = 1e-9;

/** Smallest padding around constant data, which may be zero (axis units). */
const MIN_CONSTANT_PADDING = 0.1;

/**
 * Configuration for grid lines, tick marks, and tick labels
 */
export interface GridVisualizationConfig {
  verticalGridLineSet: GridLineSet;
  horizontalGridLineSet: GridLineSet;
  xTickMarkSet: TickMarkSet;
  yTickMarkSet: TickMarkSet;
  xTickLabelSet: TickLabelSet;
  yTickLabelSet: TickLabelSet;
}

export class GraphDataManager {
  private readonly dataPoints: Vector2[] = [];
  private readonly maxDataPoints: number;
  private readonly chartTransform: ChartTransform;
  private readonly linePlot: LinePlot;
  private readonly trailNode: Node;
  private readonly trailLength: number = 5;
  /**
   * The trail dots, built once and thereafter only moved, resized and hidden.
   * {@link updateTrail} runs every frame the graph is visible, so it must not
   * allocate — same reason {@link CapacitorNode} pre-builds its charge symbols.
   */
  private readonly trailDots: Circle[] = [];
  private isManuallyZoomed: boolean = false;
  /** Tick spacings the present labels were formatted for; see {@link refreshTickLabels}. */
  private labelledXSpacing: number;
  private labelledYSpacing: number;

  // Grid and tick components
  private readonly verticalGridLineSet: GridLineSet;
  private readonly horizontalGridLineSet: GridLineSet;
  private readonly xTickMarkSet: TickMarkSet;
  private readonly yTickMarkSet: TickMarkSet;
  private readonly xTickLabelSet: TickLabelSet;
  private readonly yTickLabelSet: TickLabelSet;

  public constructor(
    chartTransform: ChartTransform,
    linePlot: LinePlot,
    trailNode: Node,
    maxDataPoints: number,
    gridConfig: GridVisualizationConfig,
  ) {
    this.chartTransform = chartTransform;
    this.linePlot = linePlot;
    this.trailNode = trailNode;
    this.maxDataPoints = maxDataPoints;
    this.verticalGridLineSet = gridConfig.verticalGridLineSet;
    this.horizontalGridLineSet = gridConfig.horizontalGridLineSet;
    this.xTickMarkSet = gridConfig.xTickMarkSet;
    this.yTickMarkSet = gridConfig.yTickMarkSet;
    this.xTickLabelSet = gridConfig.xTickLabelSet;
    this.yTickLabelSet = gridConfig.yTickLabelSet;
    this.labelledXSpacing = this.xTickLabelSet.getSpacing();
    this.labelledYSpacing = this.yTickLabelSet.getSpacing();

    for (let i = 0; i < this.trailLength; i++) {
      const dot = new Circle(TRAIL_MAX_RADIUS, {
        fill: ACPhasorColors.plotColorProperty,
        visible: false,
      });
      this.trailDots.push(dot);
      this.trailNode.addChild(dot);
    }
  }

  /**
   * Add a new data point to the graph
   */
  public addDataPoint(xValue: number, yValue: number): void {
    // Skip invalid values
    if (!(Number.isFinite(xValue) && Number.isFinite(yValue))) {
      return;
    }

    // Skip a repeat of the last sample. The graph is fed every frame, including
    // while nothing changes, and repeats would push the curve out of the buffer.
    const last = this.dataPoints[this.dataPoints.length - 1];
    if (last && last.x === xValue && last.y === yValue) {
      return;
    }

    // Add point
    this.dataPoints.push(new Vector2(xValue, yValue));

    // Remove oldest point if we exceed max
    if (this.dataPoints.length > this.maxDataPoints) {
      this.dataPoints.shift();
    }

    // Update the line plot
    this.linePlot.setDataSet(this.dataPoints);

    // Auto-scale the axes if we have data and user hasn't manually zoomed
    if (this.dataPoints.length > 0 && !this.isManuallyZoomed) {
      this.updateAxisRanges();
    }

    // Update the trail visualization
    this.updateTrail();
  }

  /**
   * Add multiple data points at once.
   * More efficient than calling addDataPoint repeatedly.
   * @param points - Array of {x, y} value pairs
   */
  public addDataPoints(points: Array<{ x: number; y: number }>): void {
    if (points.length === 0) {
      return;
    }

    // Add all valid points
    for (const { x, y } of points) {
      if (Number.isFinite(x) && Number.isFinite(y)) {
        this.dataPoints.push(new Vector2(x, y));
      }
    }

    // Remove oldest points if we exceed max
    while (this.dataPoints.length > this.maxDataPoints) {
      this.dataPoints.shift();
    }

    // Update the line plot
    this.linePlot.setDataSet(this.dataPoints);

    // Auto-scale the axes if we have data and user hasn't manually zoomed
    if (this.dataPoints.length > 0 && !this.isManuallyZoomed) {
      this.updateAxisRanges();
    }

    // Update the trail visualization
    this.updateTrail();
  }

  /**
   * Clear all data points
   */
  public clearData(): void {
    this.dataPoints.length = 0;
    this.linePlot.setDataSet([]);

    // Reset to default ranges
    const defaultRange = new Range(-10, 10);
    this.setAxisRanges(defaultRange, defaultRange);

    // Clear trail (the dots are pooled — hide them, do not discard them)
    for (const dot of this.trailDots) {
      dot.visible = false;
    }

    // Reset zoom state
    this.isManuallyZoomed = false;
  }

  /**
   * Update axis ranges to fit all data with some padding
   */
  public updateAxisRanges(): void {
    const firstPoint = this.dataPoints[0];
    if (this.dataPoints.length === 0 || !firstPoint) {
      return;
    }

    let xMin = firstPoint.x;
    let xMax = firstPoint.x;
    let yMin = firstPoint.y;
    let yMax = firstPoint.y;

    for (const point of this.dataPoints) {
      xMin = Math.min(xMin, point.x);
      xMax = Math.max(xMax, point.x);
      yMin = Math.min(yMin, point.y);
      yMax = Math.max(yMax, point.y);
    }

    const xRange = GraphDataManager.padRange(xMin, xMax);
    const yRange = GraphDataManager.padRange(yMin, yMax);

    this.setAxisRanges(xRange, yRange);
  }

  /**
   * Widen a data range by {@link RANGE_PADDING} of its span on each side, so the
   * curve fills the plot whatever its size. Data that does not vary, or varies
   * only by floating-point noise, has no span to pad, so it is centred in a range
   * set by its magnitude instead.
   */
  private static padRange(min: number, max: number): Range {
    const span = max - min;
    const magnitude = Math.max(Math.abs(min), Math.abs(max));
    const isConstant = span <= Math.max(magnitude, 1) * CONSTANT_DATA_TOLERANCE;
    const padding = isConstant ? Math.max(magnitude * RANGE_PADDING, MIN_CONSTANT_PADDING) : span * RANGE_PADDING;
    return new Range(min - padding, max + padding);
  }

  /**
   * Update tick spacing based on the range
   */
  public updateTickSpacing(xRange: Range, yRange: Range): void {
    this.applyTickSpacing(xRange, yRange);
  }

  /**
   * Move both axes to `xRange`/`yRange`, applying tick spacing first when a
   * span grows so TickLabelSet never fills a large range with a leftover small
   * step (see {@link applyChartRescale}).
   */
  public setAxisRanges(xRange: Range, yRange: Range): void {
    applyChartRescale(
      this.chartTransform.modelXRange.getLength(),
      xRange.getLength(),
      () => this.chartTransform.setModelXRange(xRange),
      () => this.applyHorizontalTickSpacing(xRange),
    );
    applyChartRescale(
      this.chartTransform.modelYRange.getLength(),
      yRange.getLength(),
      () => this.chartTransform.setModelYRange(yRange),
      () => this.applyVerticalTickSpacing(yRange),
    );
    this.refreshTickLabels();
  }

  private applyTickSpacing(xRange: Range, yRange: Range): void {
    this.applyHorizontalTickSpacing(xRange);
    this.applyVerticalTickSpacing(yRange);
    this.refreshTickLabels();
  }

  /**
   * Rebuild the tick labels when their spacing has changed. Bamboo caches labels
   * by value, but the number of decimals they need depends on the spacing.
   */
  private refreshTickLabels(): void {
    const xSpacing = this.xTickLabelSet.getSpacing();
    const ySpacing = this.yTickLabelSet.getSpacing();
    if (xSpacing !== this.labelledXSpacing) {
      this.labelledXSpacing = xSpacing;
      this.xTickLabelSet.invalidateTickLabelSet();
    }
    if (ySpacing !== this.labelledYSpacing) {
      this.labelledYSpacing = ySpacing;
      this.yTickLabelSet.invalidateTickLabelSet();
    }
  }

  private applyHorizontalTickSpacing(xRange: Range): void {
    const xSpacing = GraphDataManager.calculateTickSpacing(xRange.getLength());
    this.horizontalGridLineSet.setSpacing(xSpacing);
    this.xTickMarkSet.setSpacing(xSpacing);
    this.xTickLabelSet.setSpacing(xSpacing);
  }

  private applyVerticalTickSpacing(yRange: Range): void {
    const ySpacing = GraphDataManager.calculateTickSpacing(yRange.getLength());
    this.verticalGridLineSet.setSpacing(ySpacing);
    this.yTickMarkSet.setSpacing(ySpacing);
    this.yTickLabelSet.setSpacing(ySpacing);
  }

  /**
   * Calculate appropriate tick spacing for a given range.
   * This is a static utility method that doesn't depend on instance state.
   */
  public static calculateTickSpacing(rangeLength: number): number {
    // Handle edge cases
    if (!Number.isFinite(rangeLength) || rangeLength <= 0) {
      return 1;
    }

    // Target ~5-6 ticks to avoid too many grid lines
    const targetTicks = 5;
    const roughSpacing = rangeLength / targetTicks;

    // Handle very small spacings
    if (roughSpacing < 1e-10) {
      return 1e-10;
    }

    // Round to a nice number (1, 2, 5, 10, 20, 50, etc.)
    const magnitude = 10 ** Math.floor(Math.log10(roughSpacing));
    const residual = roughSpacing / magnitude;

    let spacing: number;
    if (residual <= 1.5) {
      spacing = magnitude;
    } else if (residual <= 3.5) {
      spacing = 2 * magnitude;
    } else if (residual <= 7.5) {
      spacing = 5 * magnitude;
    } else {
      spacing = 10 * magnitude;
    }

    // Ensure minimum spacing to prevent too many ticks
    return Math.max(spacing, rangeLength / 20);
  }

  /**
   * Update the trail visualization showing the most recent points.
   *
   * Called once per frame while the graph is visible (and again on every zoom,
   * pan and resize), so it reuses the pooled dots rather than rebuilding them:
   * unused ones are simply hidden.
   */
  public updateTrail(): void {
    // Get the last N points (up to trailLength)
    const numTrailPoints = Math.min(this.trailLength, this.dataPoints.length);

    // Start from the most recent points
    const startIndex = this.dataPoints.length - numTrailPoints;

    this.trailDots.forEach((dot, i) => {
      const point = i < numTrailPoints ? this.dataPoints[startIndex + i] : undefined;
      if (!point) {
        dot.visible = false;
        return;
      }

      // Age of this point within the trail: 0 is the oldest, 1 the newest.
      const fraction = i / (numTrailPoints - 1 || 1);

      // Size and opacity increase with recency
      // Oldest point: small and transparent
      // Newest point: large and opaque
      dot.radius = TRAIL_MIN_RADIUS + (TRAIL_MAX_RADIUS - TRAIL_MIN_RADIUS) * fraction;
      dot.opacity = TRAIL_MIN_OPACITY + (TRAIL_MAX_OPACITY - TRAIL_MIN_OPACITY) * fraction;

      // Transform model coordinates to view coordinates
      dot.center = this.chartTransform.modelToViewPosition(point);
      dot.visible = true;
    });
  }

  /**
   * Set the manually zoomed flag (called by interaction handlers)
   */
  public setManuallyZoomed(value: boolean): void {
    this.isManuallyZoomed = value;
  }

  /**
   * Get the manually zoomed state
   */
  public isManualZoom(): boolean {
    return this.isManuallyZoomed;
  }

  /**
   * Get the number of data points
   */
  public getDataPointCount(): number {
    return this.dataPoints.length;
  }
}

// Register with namespace for debugging accessibility
ACPhasorNamespace.register("GraphDataManager", GraphDataManager);
