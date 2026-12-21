import Link from "next/link";

import { StatusScreen } from "@/components/status-screen";
import { Button } from "@/components/ui/button";
import { DASHBOARD_HREF } from "@/lib/routes";

const NotFound = () => (
  <StatusScreen
    code="404"
    title="Page not found"
    description="This page or project doesn't exist, or it isn't shared with you."
  >
    <Button asChild>
      <Link href={DASHBOARD_HREF}>Back to projects</Link>
    </Button>
  </StatusScreen>
);

export default NotFound;
