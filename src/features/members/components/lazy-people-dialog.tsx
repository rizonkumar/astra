"use client";

import { lazyDialog } from "@/components/lazy-dialog";

import { usePeopleDialog } from "../store/use-people-dialog";

export const PeopleDialog = lazyDialog(
  () => import("./people-dialog").then((module) => module.PeopleDialog),
  () => usePeopleDialog(({ projectId }) => projectId !== null),
);
