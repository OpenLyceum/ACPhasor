/**
 * Configurable graph that allows users to select which properties to plot on each axis.
 * This provides a flexible way to explore relationships between any two quantities.
 *
 * Ported from Resonance. The sub-step (RK4 high-resolution data) path was removed because
 * ACPhasor's models are single-step — the graph samples each axis property's current value
 * once per frame via {@link addDataPoint}. Colors and namespace were remapped to ACPhasor,
 * and the i18n source is ACPhasor's StringManager.
 */

import { BooleanProperty, DerivedProperty, Property, type TReadOnlyProperty } from "scenerystack/axon";
import { ChartRectangle, ChartTransform, GridLineSet, LinePlot, TickLabelSet, TickMarkSet } from "scenerystack/bamboo";
import { Range, type Vector2 } from "scenerystack/dot";
import { Shape } from "scenerystack/kite";
import { Orientation } from "scenerystack/phet-core";
import { StringUtils } from "scenerystack/phetcommon";
import { FireListener, HBox, Node, Rectangle, RichText, Text } from "scenerystack/scenery";
import { PhetFont } from "scenerystack/scenery-phet";
import ACPhasorColors from "../../../ACPhasorColors.js";
import ACPhasorNamespace from "../../../ACPhasorNamespace.js";
import { StringManager } from "../../../i18n/StringManager.js";
import { formatTickValue } from "../axisScale.js";
import { GraphControlsPanel, HEADER_HEIGHT } from "./GraphControlsPanel.js";
import { GraphDataManager } from "./GraphDataManager.js";
import { GraphInteractionHandler } from "./GraphInteractionHandler.js";
import type { PlottableProperty } from "./PlottableProperty.js";

// Grid line styling
const GRID_LINE_WIDTH = 0.5;
const PLOT_LINE_WIDTH = 2;
const TICK_EXTENT = 8;
const TICK_LABEL_FONT = new PhetFont({ size: 10 });

// Axis labels
const AXIS_LABEL_FONT = new PhetFont({ size: 12 });
const X_AXIS_LABEL_OFFSET = 16;
const Y_AXIS_LABEL_OFFSET = 35;

// Axis interaction regions
const Y_AXIS_INTERACTION_WIDTH = 60;
const X_AXIS_INTERACTION_HEIGHT = 30;

// Opaque backing: how far it reaches beyond the plot, enough to cover the axis
// labels and whatever the graph is floating over.
const BACKING_LEFT = Y_AXIS_INTERACTION_WIDTH;
const BACKING_RIGHT = 8;
const BACKING_BOTTOM = X_AXIS_LABEL_OFFSET + 17;

// Control button styling
const BUTTON_SIZE = 24;
const BUTTON_PADDING = 4;
const BUTTON_SPACING = 2;
const BUTTON_CORNER_RADIUS = 3;
const BUTTON_FONT = new PhetFont({ size: 14, weight: "bold" });
const BUTTON_HOVER_OPACITY = 0.8;
const TITLE_BOTTOM_OFFSET = -5;
const HEADER_MARGIN = 10;

export class ConfigurableGraph extends Node {
  private readonly availableProperties: PlottableProperty[];
  private readonly xPropertyProperty: Property<PlottableProperty>;
  private readonly yPropertyProperty: Property<PlottableProperty>;
  private readonly chartTransform: ChartTransform;
  private readonly linePlot: LinePlot;
  private readonly backing: Rectangle;
  private readonly chartRectangle: ChartRectangle;
  private graphWidth: number;
  private graphHeight: number;
  private readonly initialWidth: number;
  private readonly initialHeight: number;

  // Drag and resize UI components
  private readonly headerBar;
  private readonly isDraggingProperty: BooleanProperty;
  /** Where the graph sat before it was first moved or resized; null until then. */
  private homeTranslation: Vector2 | null = null;
  private readonly isResizingProperty: BooleanProperty;

  // Trail points
  private readonly trailNode: Node;

  // Clipped data container for line plot and trail
  private readonly clippedDataContainer: Node;

  // Visibility control
  private readonly graphVisibleProperty: BooleanProperty;
  private readonly graphContentNode: Node;

  // Axis labels
  private readonly xAxisLabelNode: RichText;
  private readonly yAxisLabelNode: RichText;
  private readonly xAxisLabelStringProperty: TReadOnlyProperty<string>;
  private readonly yAxisLabelStringProperty: TReadOnlyProperty<string>;

  // Grid and tick components
  private readonly verticalGridLineSet: GridLineSet;
  private readonly horizontalGridLineSet: GridLineSet;
  private readonly xTickMarkSet: TickMarkSet;
  private readonly yTickMarkSet: TickMarkSet;
  private readonly xTickLabelSet: TickLabelSet;
  private readonly yTickLabelSet: TickLabelSet;

  // Invisible interaction regions for axis controls
  private readonly xAxisInteractionRegion: Rectangle;
  private readonly yAxisInteractionRegion: Rectangle;

  // Module instances
  private readonly dataManager: GraphDataManager;
  private readonly interactionHandler: GraphInteractionHandler;
  private readonly controlsPanel: GraphControlsPanel;

  // Control buttons
  private readonly rescaleButton: Node;
  private readonly controlButtonsPanel: Node;
  private readonly titlePanel: Node;

  /**
   * @param availableProperties - List of properties that can be plotted
   * @param initialXProperty - Initial property for x-axis
   * @param initialYProperty - Initial property for y-axis
   * @param width - Graph width in pixels
   * @param height - Graph height in pixels
   * @param listParent - Parent node for combo box lists
   * @param maxDataPoints - Maximum number of points to store
   */
  public constructor(
    availableProperties: PlottableProperty[],
    initialXProperty: PlottableProperty,
    initialYProperty: PlottableProperty,
    width: number,
    height: number,
    listParent: Node,
    maxDataPoints: number = 2000,
  ) {
    super();

    this.availableProperties = availableProperties;
    this.graphWidth = width;
    this.graphHeight = height;
    this.initialWidth = width;
    this.initialHeight = height;

    // Properties to track current axis selections
    this.xPropertyProperty = new Property(initialXProperty);
    this.yPropertyProperty = new Property(initialYProperty);

    // Property to control graph visibility
    this.graphVisibleProperty = new BooleanProperty(false);

    // Properties for drag and resize states
    this.isDraggingProperty = new BooleanProperty(false);
    this.isResizingProperty = new BooleanProperty(false);

    // Create a container for all graph content
    this.graphContentNode = new Node();

    // Create chart transform with initial ranges
    const initialRange = new Range(-10, 10);
    this.chartTransform = new ChartTransform({
      viewWidth: width,
      viewHeight: height,
      modelXRange: initialRange,
      modelYRange: initialRange,
    });

    // The graph floats over other content, whose labels must not show through its own.
    this.backing = new Rectangle(0, 0, 0, 0, {
      fill: ACPhasorColors.panelBackgroundColorProperty,
      stroke: ACPhasorColors.panelBorderColorProperty,
      pickable: true,
    });
    this.updateBacking();
    this.addChild(this.backing);

    // Create chart background
    this.chartRectangle = new ChartRectangle(this.chartTransform, {
      fill: ACPhasorColors.graphBackgroundProperty,
      stroke: ACPhasorColors.panelBorderColorProperty,
    });
    this.graphContentNode.addChild(this.chartRectangle);

    // Create grid lines, tick marks, and tick labels
    const initialSpacing = GraphDataManager.calculateTickSpacing(initialRange.getLength());

    this.verticalGridLineSet = new GridLineSet(this.chartTransform, Orientation.VERTICAL, initialSpacing, {
      stroke: ACPhasorColors.gridLinesProperty,
      lineWidth: GRID_LINE_WIDTH,
    });
    this.graphContentNode.addChild(this.verticalGridLineSet);

    this.horizontalGridLineSet = new GridLineSet(this.chartTransform, Orientation.HORIZONTAL, initialSpacing, {
      stroke: ACPhasorColors.gridLinesProperty,
      lineWidth: GRID_LINE_WIDTH,
    });
    this.graphContentNode.addChild(this.horizontalGridLineSet);

    this.xTickMarkSet = new TickMarkSet(this.chartTransform, Orientation.HORIZONTAL, initialSpacing, {
      edge: "min",
      extent: TICK_EXTENT,
      stroke: ACPhasorColors.panelBorderColorProperty,
    });
    this.graphContentNode.addChild(this.xTickMarkSet);

    this.yTickMarkSet = new TickMarkSet(this.chartTransform, Orientation.VERTICAL, initialSpacing, {
      edge: "min",
      extent: TICK_EXTENT,
      stroke: ACPhasorColors.panelBorderColorProperty,
    });
    this.graphContentNode.addChild(this.yTickMarkSet);

    this.xTickLabelSet = new TickLabelSet(this.chartTransform, Orientation.HORIZONTAL, initialSpacing, {
      edge: "min",
      createLabel: (value: number) =>
        new Text(this.formatTick(value, this.chartTransform.modelXRange), {
          font: TICK_LABEL_FONT,
          fill: ACPhasorColors.textColorProperty,
        }),
    });
    this.graphContentNode.addChild(this.xTickLabelSet);

    this.yTickLabelSet = new TickLabelSet(this.chartTransform, Orientation.VERTICAL, initialSpacing, {
      edge: "min",
      createLabel: (value: number) =>
        new Text(this.formatTick(value, this.chartTransform.modelYRange), {
          font: TICK_LABEL_FONT,
          fill: ACPhasorColors.textColorProperty,
        }),
    });
    this.graphContentNode.addChild(this.yTickLabelSet);

    // Create invisible interaction regions for axis controls
    // These regions capture mouse/touch events across the entire tick label area,
    // not just on the text labels themselves
    const axisInteractionWidth = Y_AXIS_INTERACTION_WIDTH;
    const axisInteractionHeight = X_AXIS_INTERACTION_HEIGHT;

    // Y-axis interaction region (left side of graph, covering full height)
    this.yAxisInteractionRegion = new Rectangle(-axisInteractionWidth, 0, axisInteractionWidth, height, {
      fill: "transparent",
      pickable: true,
    });
    this.graphContentNode.addChild(this.yAxisInteractionRegion);

    // X-axis interaction region (bottom of graph, covering full width)
    this.xAxisInteractionRegion = new Rectangle(0, height, width, axisInteractionHeight, {
      fill: "transparent",
      pickable: true,
    });
    this.graphContentNode.addChild(this.xAxisInteractionRegion);

    // Create line plot
    this.linePlot = new LinePlot(this.chartTransform, [], {
      stroke: ACPhasorColors.plotColorProperty,
      lineWidth: PLOT_LINE_WIDTH,
    });

    // Create trail node for showing recent points
    this.trailNode = new Node();

    // Wrap line plot and trail in a clipped container to prevent overflow beyond the grid
    this.clippedDataContainer = new Node({
      children: [this.linePlot, this.trailNode],
      clipArea: Shape.rect(0, 0, width, height),
    });
    this.graphContentNode.addChild(this.clippedDataContainer);

    // Create axis labels. They follow the selected quantity and the locale.
    this.xAxisLabelStringProperty = this.createAxisLabelStringProperty(this.xPropertyProperty);
    this.yAxisLabelStringProperty = this.createAxisLabelStringProperty(this.yPropertyProperty);
    this.xAxisLabelNode = new RichText(this.xAxisLabelStringProperty, {
      font: AXIS_LABEL_FONT,
      fill: ACPhasorColors.textColorProperty,
      centerX: this.graphWidth / 2,
      top: this.graphHeight + X_AXIS_LABEL_OFFSET,
    });
    this.graphContentNode.addChild(this.xAxisLabelNode);

    this.yAxisLabelNode = new RichText(this.yAxisLabelStringProperty, {
      font: AXIS_LABEL_FONT,
      fill: ACPhasorColors.textColorProperty,
      rotation: -Math.PI / 2,
      centerY: this.graphHeight / 2,
      right: -Y_AXIS_LABEL_OFFSET,
    });
    this.graphContentNode.addChild(this.yAxisLabelNode);

    // Initialize data manager
    this.dataManager = new GraphDataManager(this.chartTransform, this.linePlot, this.trailNode, maxDataPoints, {
      verticalGridLineSet: this.verticalGridLineSet,
      horizontalGridLineSet: this.horizontalGridLineSet,
      xTickMarkSet: this.xTickMarkSet,
      yTickMarkSet: this.yTickMarkSet,
      xTickLabelSet: this.xTickLabelSet,
      yTickLabelSet: this.yTickLabelSet,
    });

    // Create controls panel helper
    const controlsPanel = new GraphControlsPanel(
      this.availableProperties,
      this.xPropertyProperty,
      this.yPropertyProperty,
      this.graphWidth,
    );
    this.controlsPanel = controlsPanel;

    // Create title panel with combo boxes for axis selection
    this.titlePanel = controlsPanel.createTitlePanel(listParent);
    this.graphContentNode.addChild(this.titlePanel);

    // Create control buttons panel with rescale, zoom, and pan buttons
    const buttonSize = BUTTON_SIZE;
    const buttonSpacing = BUTTON_SPACING;

    // Helper function to create a button
    const graphA11y = StringManager.getInstance().getGraphA11yStrings();
    const createButton = (label: string, accessibleName: TReadOnlyProperty<string>, onClick: () => void): Node => {
      const buttonText = new Text(label, {
        font: BUTTON_FONT,
        fill: ACPhasorColors.textColorProperty,
      });

      const buttonBackground = new Rectangle(0, 0, buttonSize, buttonSize, BUTTON_CORNER_RADIUS, BUTTON_CORNER_RADIUS, {
        fill: ACPhasorColors.panelBackgroundColorProperty,
        stroke: ACPhasorColors.panelBorderColorProperty,
        cursor: "pointer",
      });

      // A real <button> in the PDOM: focusable, named, and fired by Enter/Space
      // through the FireListener below, so the graph works from the keyboard.
      const button = new Node({
        children: [buttonBackground, buttonText],
        tagName: "button",
        accessibleName: accessibleName,
      });

      // Center the text in the button
      buttonText.center = buttonBackground.center;

      // Add hover effect
      button.addInputListener({
        enter: () => {
          buttonBackground.opacity = BUTTON_HOVER_OPACITY;
        },
        exit: () => {
          buttonBackground.opacity = 1.0;
        },
      });

      // Add click handler
      button.addInputListener(
        new FireListener({
          fire: onClick,
        }),
      );

      return button;
    };

    // Create rescale button
    this.rescaleButton = createButton("↻", graphA11y.rescaleStringProperty, () => {
      // Reset manual zoom flag and rescale to fit data
      this.dataManager.setManuallyZoomed(false);
      this.dataManager.updateAxisRanges();
    });

    // Create zoom buttons (will be wired up after interactionHandler is created)
    const zoomInButton = createButton("+", graphA11y.zoomInStringProperty, () => {
      this.interactionHandler.zoomIn();
    });

    const zoomOutButton = createButton("−", graphA11y.zoomOutStringProperty, () => {
      this.interactionHandler.zoomOut();
    });

    // Create pan buttons (will be wired up after interactionHandler is created)
    const panLeftButton = createButton("←", graphA11y.panLeftStringProperty, () => {
      this.interactionHandler.pan("left");
    });

    const panRightButton = createButton("→", graphA11y.panRightStringProperty, () => {
      this.interactionHandler.pan("right");
    });

    const panUpButton = createButton("↑", graphA11y.panUpStringProperty, () => {
      this.interactionHandler.pan("up");
    });

    const panDownButton = createButton("↓", graphA11y.panDownStringProperty, () => {
      this.interactionHandler.pan("down");
    });

    // Create HBox to hold all buttons
    this.controlButtonsPanel = new HBox({
      children: [
        this.rescaleButton,
        zoomInButton,
        zoomOutButton,
        panLeftButton,
        panRightButton,
        panUpButton,
        panDownButton,
      ],
      spacing: buttonSpacing,
    });

    this.graphContentNode.addChild(this.controlButtonsPanel);
    this.layoutHeader();
    // The title's width follows the locale.
    this.titlePanel.localBoundsProperty.lazyLink(() => this.layoutHeader());

    // Keep the labels centred as their text changes, and start a fresh trace
    // whenever an axis changes quantity.
    this.xAxisLabelStringProperty.link(() => {
      this.xAxisLabelNode.centerX = this.graphWidth / 2;
    });
    this.yAxisLabelStringProperty.link(() => {
      this.yAxisLabelNode.centerY = this.graphHeight / 2;
    });
    this.xPropertyProperty.lazyLink(() => this.clearData());
    this.yPropertyProperty.lazyLink(() => this.clearData());

    // Create header bar (checkbox is now in ToolsControlPanel)
    this.headerBar = controlsPanel.createHeaderBar();

    // Add header bar first (so it's behind the combo boxes in z-order)
    this.addChild(this.headerBar);

    // Add the graph content container (so combo boxes appear in front of header bar)
    this.addChild(this.graphContentNode);

    // Initialize interaction handler
    this.interactionHandler = new GraphInteractionHandler(
      {
        chartTransform: this.chartTransform,
        chartRectangle: this.chartRectangle,
        dataManager: this.dataManager,
      },
      {
        isDraggingProperty: this.isDraggingProperty,
        isResizingProperty: this.isResizingProperty,
      },
      {
        headerBar: this.headerBar,
        graphNode: this,
        xTickLabelSet: this.xTickLabelSet,
        yTickLabelSet: this.yTickLabelSet,
        xAxisInteractionRegion: this.xAxisInteractionRegion,
        yAxisInteractionRegion: this.yAxisInteractionRegion,
      },
      {
        width: this.graphWidth,
        height: this.graphHeight,
      },
      this.resizeGraph.bind(this),
    );

    // Setup all interactions
    this.interactionHandler.initialize();

    // Create and add resize handles
    const resizeHandles = this.interactionHandler.createResizeHandles();
    for (const handle of resizeHandles) {
      this.addChild(handle);
    }

    // Link visibility property to the content node, header bar, and resize handles
    this.graphVisibleProperty.link((visible) => {
      this.graphContentNode.visible = visible;
      this.backing.visible = visible;
      this.headerBar.visible = visible;
      for (const handle of resizeHandles) {
        handle.visible = visible;
      }
    });

    // Add visual feedback for drag and resize operations
    // The screen positions the graph after constructing it, so the home position is
    // whatever it holds when the student first starts dragging or resizing it (the left
    // and top handles move it too); Reset All returns there.
    const recordHome = (isMoving: boolean): void => {
      if (isMoving && this.homeTranslation === null) {
        this.homeTranslation = this.translation.copy();
      }
    };
    this.isDraggingProperty.lazyLink(recordHome);
    this.isResizingProperty.lazyLink(recordHome);
    this.isDraggingProperty.link((isDragging) => {
      this.opacity = isDragging ? 0.8 : 1.0;
      this.headerBar.cursor = isDragging ? "grabbing" : "grab";
    });

    this.isResizingProperty.link((isResizing) => {
      this.opacity = isResizing ? 0.8 : 1.0;
    });
  }

  /**
   * An axis label, "name (unit)", for whichever quantity the axis shows. It
   * depends on every quantity's name, so a locale change updates it too.
   */
  private createAxisLabelStringProperty(
    propertyProperty: TReadOnlyProperty<PlottableProperty>,
  ): TReadOnlyProperty<string> {
    const patternProperty = StringManager.getInstance().getLabelStrings().axisLabelWithUnitPatternStringProperty;
    const nameProperties = this.availableProperties
      .map((plottable) => plottable.name)
      .filter((name): name is TReadOnlyProperty<string> => typeof name !== "string");
    return DerivedProperty.deriveAny([propertyProperty, patternProperty, ...nameProperties], () => {
      const plottable = propertyProperty.value;
      const name = typeof plottable.name === "string" ? plottable.name : plottable.name.value;
      return plottable.unit ? StringUtils.fillIn(patternProperty.value, { name: name, unit: plottable.unit }) : name;
    });
  }

  /** A tick label with just enough decimals for the spacing its axis range gets. */
  private formatTick(value: number, range: Range): string {
    return formatTickValue(value, GraphDataManager.calculateTickSpacing(range.getLength()));
  }

  /**
   * Share the header between the buttons and the title, which keeps the buttons
   * off the curve. A graph too narrow for both has its buttons inside the plot.
   */
  private layoutHeader(): void {
    const fits = this.controlButtonsPanel.width + this.titlePanel.width + 3 * HEADER_MARGIN <= this.graphWidth;
    this.titlePanel.bottom = TITLE_BOTTOM_OFFSET;
    if (fits) {
      this.titlePanel.right = this.graphWidth - HEADER_MARGIN;
      this.controlButtonsPanel.left = HEADER_MARGIN;
      this.controlButtonsPanel.centerY = -HEADER_HEIGHT / 2;
    } else {
      this.titlePanel.centerX = this.graphWidth / 2;
      this.controlButtonsPanel.left = BUTTON_PADDING;
      this.controlButtonsPanel.top = BUTTON_PADDING;
    }
  }

  /** Fit the opaque backing to the present plot size. */
  private updateBacking(): void {
    this.backing.setRect(
      -BACKING_LEFT,
      -HEADER_HEIGHT,
      BACKING_LEFT + this.graphWidth + BACKING_RIGHT,
      HEADER_HEIGHT + this.graphHeight + BACKING_BOTTOM,
    );
  }

  /**
   * Resize the graph to new dimensions
   */
  private resizeGraph(newWidth: number, newHeight: number): void {
    this.graphWidth = newWidth;
    this.graphHeight = newHeight;
    this.updateBacking();

    // Update header bar
    GraphControlsPanel.updateHeaderBarWidth(this.headerBar, newWidth);

    // Update clipping area BEFORE updating chart transform to prevent temporary clipping during resize
    this.clippedDataContainer.clipArea = Shape.rect(0, 0, newWidth, newHeight);

    // Update chart transform
    this.chartTransform.setViewWidth(newWidth);
    this.chartTransform.setViewHeight(newHeight);

    // Update invisible interaction regions
    const axisInteractionWidth = 60;
    const axisInteractionHeight = 30;
    this.yAxisInteractionRegion.setRect(-axisInteractionWidth, 0, axisInteractionWidth, newHeight);
    this.xAxisInteractionRegion.setRect(0, newHeight, newWidth, axisInteractionHeight);

    // Update axis labels positions
    this.xAxisLabelNode.centerX = newWidth / 2;
    this.xAxisLabelNode.top = newHeight + X_AXIS_LABEL_OFFSET;
    this.yAxisLabelNode.centerY = newHeight / 2;

    this.layoutHeader();

    // Update interaction handler dimensions
    this.interactionHandler.updateDimensions(newWidth, newHeight);
    this.interactionHandler.updateResizeHandlePositions();

    // Update trail with new transform
    this.dataManager.updateTrail();
  }

  /**
   * Add a new data point sampled from the current x and y axis property values.
   * Call this once per frame (e.g. from the screen view's step) while the graph is visible.
   */
  public addDataPoint(): void {
    const xValue = this.xPropertyProperty.value.property.value;
    const yValue = this.yPropertyProperty.value.property.value;

    this.dataManager.addDataPoint(xValue, yValue);
  }

  /**
   * Clear all data points
   */
  public clearData(): void {
    this.dataManager.clearData();
  }

  /**
   * Get the current x-axis property
   * @unused Not called from outside this class.
   */
  public getXProperty(): PlottableProperty {
    return this.xPropertyProperty.value;
  }

  /**
   * Get the current y-axis property
   * @unused Not called from outside this class.
   */
  public getYProperty(): PlottableProperty {
    return this.yPropertyProperty.value;
  }

  /**
   * Get the graph visibility property
   */
  public getGraphVisibleProperty(): BooleanProperty {
    return this.graphVisibleProperty;
  }

  /**
   * Reset the graph to its initial state
   */
  public reset(): void {
    // Reset visibility property to initial value (false)
    this.graphVisibleProperty.reset();

    // Reset graph size to initial dimensions if it has been resized
    if (this.graphWidth !== this.initialWidth || this.graphHeight !== this.initialHeight) {
      this.resizeGraph(this.initialWidth, this.initialHeight);
    }

    // Restore the chosen quantities and the dragged position. Resetting the axis
    // Properties clears the data through their lazyLinks; clearData() below covers
    // the case where they were already at their defaults.
    this.xPropertyProperty.reset();
    this.yPropertyProperty.reset();
    if (this.homeTranslation !== null) {
      this.translation = this.homeTranslation;
    }

    // Clear all data
    this.clearData();
  }

  /**
   * Release everything this graph holds: the pointer listeners, the combo boxes
   * and their derived Properties, its content nodes, and its own axis-selection state. The
   * {@link PlottableProperty} list it was given is only ever sampled, never
   * linked, so those model Properties are left alone.
   */
  public override dispose(): void {
    this.interactionHandler.dispose();
    this.controlsPanel.dispose();
    this.headerBar.dispose();
    this.backing.dispose();
    // Everything else in the graph: the zoom/pan buttons are named by global a11y strings
    // and call back into this graph, and the chart, tick and label nodes are painted with
    // global colors. Left undisposed, those globals keep the whole graph reachable.
    this.graphContentNode.disposeSubtree();
    this.graphVisibleProperty.dispose();
    this.isDraggingProperty.dispose();
    this.isResizingProperty.dispose();
    this.xAxisLabelStringProperty.dispose();
    this.yAxisLabelStringProperty.dispose();
    // Last: the combo boxes above were listening to these.
    this.xPropertyProperty.dispose();
    this.yPropertyProperty.dispose();
    super.dispose();
  }
}

// Register with namespace for debugging accessibility
ACPhasorNamespace.register("ConfigurableGraph", ConfigurableGraph);
