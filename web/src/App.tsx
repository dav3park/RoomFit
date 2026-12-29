import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import Navbar from "./components/ui/Navbar";

const Home = lazy(() => import("./pages/Home").then((module) => ({ default: module.Home })));
const Rooms = lazy(() => import("./pages/Rooms"));
const Workspace = lazy(() => import("./pages/Workspace"));
const LayoutConfirm = lazy(() => import("./pages/LayoutConfirm"));

const WorkspaceDemo = lazy(() => import("./pages/WorkspaceDemo"));

/** Pages that became part of the workspace. Old links and bookmarks still open it. */
const movedToWorkspace = ["/manage-furniture", "/preference", "/reference-image", "/recommendation", "/editor"];

export default function App() {
  return <BrowserRouter><AppRoutes /></BrowserRouter>;
}

function AppRoutes() {
  const hasOwnHeader = ["/workspace-demo", "/workspace", ...movedToWorkspace].includes(useLocation().pathname.replace(/\/+$/, ""));
  return (
    <>
      {!hasOwnHeader && <Navbar />}

      <div className={hasOwnHeader ? undefined : "pt-19"}>
        <Suspense fallback={<RouteLoadingFallback />}>
          <Routes>
            <Route path="/workspace-demo" element={<WorkspaceDemo />} />
            <Route path="/" element={<Home />} />
            <Route path="/rooms" element={<Rooms />} />
            <Route path="/workspace" element={<Workspace />} />
            <Route path="/layout-confirm" element={<LayoutConfirm />} />
            {movedToWorkspace.map((path) => <Route key={path} path={path} element={<Navigate to="/workspace" replace />} />)}
          </Routes>
        </Suspense>
      </div>
    </>
  );
}

function RouteLoadingFallback() {
  return (
    <main className="grid min-h-[calc(100vh-76px)] place-items-center bg-[#fbfbfb] text-sm font-semibold text-[#777777]">
      화면을 준비하는 중...
    </main>
  );
}
