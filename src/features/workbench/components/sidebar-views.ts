import {
  FilesIcon,
  FlaskConicalIcon,
  GitBranchIcon,
  HistoryIcon,
  ListTreeIcon,
  SearchIcon,
  type LucideIcon,
} from "lucide-react";

import type { ActionId } from "../actions";
import type { SidebarView } from "../store/use-workbench-store";

export interface SidebarViewInfo {
  value: SidebarView;
  label: string;
  icon: LucideIcon;
  action: ActionId;
}

/** Sidebar views in activity bar order. */
export const SIDEBAR_VIEWS: SidebarViewInfo[] = [
  {
    value: "explorer",
    label: "Explorer",
    icon: FilesIcon,
    action: "view.explorer",
  },
  { value: "search", label: "Search", icon: SearchIcon, action: "view.search" },
  {
    value: "sourceControl",
    label: "Source control",
    icon: GitBranchIcon,
    action: "view.sourceControl",
  },
  {
    value: "tests",
    label: "Tests",
    icon: FlaskConicalIcon,
    action: "view.tests",
  },
  {
    value: "history",
    label: "File history",
    icon: HistoryIcon,
    action: "view.history",
  },
  {
    value: "outline",
    label: "Outline",
    icon: ListTreeIcon,
    action: "view.outline",
  },
];
