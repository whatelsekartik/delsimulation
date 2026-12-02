import Workspace from "@/components/Workspace";

/** Kept so existing /lab?lab=… and /lab?project=… links continue to work. */
export default function LabPage() {
  return <Workspace />;
}
