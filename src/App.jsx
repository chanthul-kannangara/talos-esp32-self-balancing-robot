import { lazy } from "react";
import DashboardWorkspace from "./DashboardWorkspace";
import LoginPage from "./components/LoginPage";
import { useAuthSession } from "./hooks/useAuthSession";
import { useRobotDashboard } from "./hooks/useRobotDashboard";
import { usePoseFeed } from "./hooks/usePoseFeed";
import { useThemePreference } from "./hooks/useThemePreference";
import { useWebMCP } from "./hooks/useWebMCP";

const CameraPanel = lazy(() => import("./components/CameraPanel"));
const WebMcpConsole = lazy(() => import("./components/WebMcpConsole"));

export default function App() {
  const { handleThemeToggle, theme } = useThemePreference();
  const { authLoading, authUser, handleSignOut } = useAuthSession();
  const showDashboardPreview = import.meta.env.DEV &&
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).has("preview-dashboard");

  if (authLoading) {
    return (
      <main className="auth-shell">
        <section className="auth-loading panel" role="status">
          <span className="cursor-blink" aria-hidden="true" />
          Opening your workspace…
        </section>
      </main>
    );
  }

  if (!authUser && !showDashboardPreview) {
    return <LoginPage theme={theme} onThemeToggle={handleThemeToggle} />;
  }

  return (
    <DashboardApp
      authUser={authUser || { email: "local preview" }}
      preview={showDashboardPreview}
      handleSignOut={handleSignOut}
      handleThemeToggle={handleThemeToggle}
      theme={theme}
    />
  );
}

function DashboardApp(props) {
  const dashboard = useRobotDashboard(props.preview);
  const poseFeed = usePoseFeed(dashboard.dashboardStatus);
  const webmcp = useWebMCP(dashboard);
  return <DashboardWorkspace {...props} dashboard={dashboard} poseFeed={poseFeed}
    webmcp={webmcp} CameraPanel={CameraPanel} WebMcpConsole={WebMcpConsole} />;
}
