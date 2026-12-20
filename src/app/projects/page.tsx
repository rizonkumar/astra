import type { Metadata } from "next";

import { ProjectsView } from "@/features/projects/components/projects-view";

export const metadata: Metadata = { title: "Projects" };

/** The dashboard. The app's auth gate shows sign-in to signed-out visitors. */
const ProjectsPage = () => <ProjectsView />;

export default ProjectsPage;
