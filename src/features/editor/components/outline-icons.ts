import {
  BoxIcon,
  BracesIcon,
  HashIcon,
  type LucideIcon,
  ShapesIcon,
  SquareFunctionIcon,
  VariableIcon,
} from "lucide-react";

import type { OutlineItem } from "../lib/editor-commands";

export const OUTLINE_ICONS: Record<OutlineItem["kind"], LucideIcon> = {
  function: SquareFunctionIcon,
  method: SquareFunctionIcon,
  class: BoxIcon,
  variable: VariableIcon,
  type: ShapesIcon,
  rule: BracesIcon,
  heading: HashIcon,
};
