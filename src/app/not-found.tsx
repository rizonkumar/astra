import Link from "next/link";

import { StatusScreen } from "@/components/status-screen";
import { Button } from "@/components/ui/button";

const NotFound = () => (
  <StatusScreen
    code="404"
    title="Nothing moored here"
    description="This page or project doesn't exist, or it belongs to someone else."
  >
    <Button asChild>
      <Link href="/">Back to projects</Link>
    </Button>
  </StatusScreen>
);

export default NotFound;
