/** Mermaid's colours from a theme's tokens: greys of its text and ground. */
import { contrastRatio, mix } from "@/lib/themes/contrast";
import type { ThemeUi } from "@/lib/themes/types";

/** The app's fonts don't load inside an image, so diagrams use the system's. */
export const DIAGRAM_FONT = "ui-sans-serif, system-ui, sans-serif";

/** Twelve greys, from 0 to 11, in an order that keeps neighbours apart. */
const SLICES = [0, 7, 3, 11, 5, 9, 1, 8, 4, 10, 2, 6];

const numbered = (
  names: readonly string[],
  count: number,
  value: (index: number) => string,
  from = 0,
) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, index) =>
      names.map((name) => [
        name.replace("#", String(index + from)),
        value(index),
      ]),
    ).flat(),
  );

export const diagramColors = (ui: ThemeUi, dark: boolean) => {
  // What the block around it is painted with (see `SURFACE`).
  const ground = mix(ui.muted, ui.background, 0.45);
  const ink = (share: number) => mix(ui.foreground, ground, share);
  const text = ink(1);
  const line = mix(ui.mutedForeground, ground, 1);
  const edge = ink(0.45);
  const node = ink(0.08);
  const quiet = ink(0.04);
  /** Fills next to each other differ, and text stays readable on them. */
  const step = (index: number) => ink([0.08, 0.18, 0.13, 0.23][index % 4]);
  /** The strongest fill that text is still readable on. */
  let most = 0.37;
  while (most > 0.23 && contrastRatio(text, ink(most)) < 4.6) most -= 0.01;
  /** A pie's legend has only the greys to go by, so none comes twice. */
  const slice = (index: number) =>
    ink(0.05 + (most - 0.05) * (SLICES[index] / 11));
  /** Lines and dots on the ground. */
  const strong = (index: number) => ink([1, 0.72, 0.86, 0.66][index % 4]);
  const on = (fill: string) =>
    contrastRatio(text, fill) >= contrastRatio(ground, fill) ? text : ground;

  return {
    /** Not Mermaid's: the fills in a row, for settings that take a list. */
    steps: [0, 1, 2, 3].map(step),
    darkMode: dark,
    background: ground,
    fontFamily: DIAGRAM_FONT,
    fontSize: "14px",
    dropShadow: "none",
    useGradient: false,
    primaryColor: node,
    primaryTextColor: text,
    primaryBorderColor: edge,
    secondaryColor: step(2),
    secondaryTextColor: text,
    secondaryBorderColor: edge,
    tertiaryColor: quiet,
    tertiaryTextColor: text,
    tertiaryBorderColor: edge,
    textColor: text,
    titleColor: text,
    lineColor: line,
    arrowheadColor: line,
    mainBkg: node,
    nodeBkg: node,
    nodeBorder: edge,
    nodeTextColor: text,
    clusterBkg: quiet,
    clusterBorder: ink(0.25),
    edgeLabelBackground: ground,
    defaultLinkColor: line,
    noteBkgColor: step(2),
    noteTextColor: text,
    noteBorderColor: edge,
    // Sequence
    actorBkg: node,
    actorBorder: edge,
    actorTextColor: text,
    actorLineColor: ink(0.3),
    signalColor: line,
    signalTextColor: text,
    labelBoxBkgColor: node,
    labelBoxBorderColor: edge,
    labelTextColor: text,
    loopTextColor: text,
    activationBkgColor: step(1),
    activationBorderColor: edge,
    sequenceNumberColor: ground,
    rectBkgColor: quiet,
    // State, class, entities
    stateBkg: node,
    stateLabelColor: text,
    specialStateColor: line,
    transitionColor: line,
    transitionLabelColor: text,
    labelBackgroundColor: ground,
    compositeBackground: quiet,
    compositeTitleBackground: node,
    compositeBorder: edge,
    altBackground: quiet,
    innerEndBackground: line,
    classText: text,
    attributeBackgroundColorOdd: ground,
    attributeBackgroundColorEven: quiet,
    rowOdd: ground,
    rowEven: quiet,
    relationColor: line,
    relationLabelColor: text,
    relationLabelBackground: ground,
    requirementBackground: node,
    requirementBorderColor: edge,
    requirementTextColor: text,
    personBkg: node,
    personBorder: edge,
    // Gantt
    sectionBkgColor: quiet,
    sectionBkgColor2: node,
    altSectionBkgColor: ground,
    gridColor: ink(0.2),
    taskBkgColor: step(1),
    taskBorderColor: edge,
    taskTextColor: text,
    taskTextDarkColor: text,
    taskTextLightColor: text,
    taskTextOutsideColor: text,
    taskTextClickableColor: text,
    activeTaskBkgColor: step(3),
    activeTaskBorderColor: text,
    doneTaskBkgColor: node,
    doneTaskBorderColor: ink(0.25),
    critBkgColor: step(3),
    critBorderColor: text,
    todayLineColor: text,
    vertLineColor: line,
    excludeBkgColor: node,
    // Pie
    ...numbered(["pie#"], 12, slice, 1),
    pieTitleTextColor: text,
    pieSectionTextColor: text,
    pieLegendTextColor: text,
    pieStrokeColor: edge,
    pieOuterStrokeColor: edge,
    pieOpacity: "1",
    // Mind maps, timelines, journeys
    ...numbered(["cScale#"], 12, step),
    ...numbered(["cScaleLabel#"], 12, () => text),
    // The line under a node, which would shout in the colour of the text.
    ...numbered(["cScalePeer#", "cScaleInv#"], 12, () => edge),
    ...numbered(["fillType#"], 8, step),
    scaleLabelColor: text,
    // Git
    ...numbered(["git#"], 8, strong),
    ...numbered(["gitInv#"], 8, () => ground),
    ...numbered(["gitBranchLabel#"], 8, (index) => on(strong(index))),
    branchLabelColor: text,
    commitLabelColor: text,
    commitLabelBackground: ground,
    tagLabelColor: text,
    tagLabelBackground: node,
    tagLabelBorder: edge,
    // Quadrants and charts
    ...numbered(["quadrant#Fill"], 4, step, 1),
    ...numbered(["quadrant#TextFill"], 4, () => text, 1),
    quadrantPointFill: text,
    quadrantPointTextFill: text,
    quadrantXAxisTextFill: text,
    quadrantYAxisTextFill: text,
    quadrantTitleFill: text,
    quadrantInternalBorderStrokeFill: ink(0.25),
    quadrantExternalBorderStrokeFill: edge,
    xyChart: {
      backgroundColor: ground,
      titleColor: text,
      xAxisTitleColor: text,
      xAxisLabelColor: text,
      xAxisTickColor: line,
      xAxisLineColor: line,
      yAxisTitleColor: text,
      yAxisLabelColor: text,
      yAxisTickColor: line,
      yAxisLineColor: line,
      plotColorPalette: [0, 1, 2, 3].map(strong).join(","),
    },
    ...numbered(["venn#"], 8, step, 1),
    vennTitleTextColor: text,
    vennSetTextColor: text,
    // Architecture
    archEdgeColor: line,
    archEdgeArrowColor: line,
    archGroupBorderColor: edge,
    errorBkgColor: node,
    errorTextColor: text,
  };
};
