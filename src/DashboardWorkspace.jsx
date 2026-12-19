import { lazy, Suspense, useCallback, useState } from "react";
import { ArrowUpRight, Camera, CircleHelp, MoveVertical } from "lucide-react";
import HipHistory, { useHipHistory } from "./components/HipHistory";
import { pendingArm } from "./services/robotHealth";
import ActivityLog from "./components/ActivityLog";
import AttitudePanel from "./components/AttitudePanel";
import ControlPanel from "./components/ControlPanel";
import DashboardNavigation from "./components/DashboardNavigation";
import EmergencyStop from "./components/EmergencyStop";
import Header from "./components/Header";
import SafetyControlPanel from "./components/SafetyControlPanel";
import ServoControls from "./components/ServoControls";
import RobotPosePanel from "./components/RobotPosePanel";
import StatusGrid from "./components/StatusGrid";
import WifiSetupPanel from "./components/WifiSetupPanel";

const ReviewLab = lazy(() => import("./components/ReviewLab"));

export default function DashboardWorkspace({
  authUser, handleSignOut, handleThemeToggle, theme, preview,
  dashboard, poseFeed, webmcp, CameraPanel, WebMcpConsole, demoBar,
}) {
  const [activeSection, setActiveSection] = useState("control");
  const [showReplay, setShowReplay] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [isWebMcpOpen, setIsWebMcpOpen] = useState(false);
  const closeWebMcp = useCallback(() => setIsWebMcpOpen(false), []);

  function openSection(section) {
    setActiveSection(section);
    if (section !== "connections") setCameraOpen(false);
    if (section !== "telemetry") setShowReplay(false);
    window.requestAnimationFrame(() => {
      document.getElementById(`tab-${section}`)?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: "instant" });
    });
  }
  const {
    activityEntries, commandFeedback, stopMessage, balanceTuning, cameraUrl, dashboardStatus,
    configBlock, supported, setSupported, supportDisabled,
    fallAngleLimitDeg, handleBalanceTuningApply, handleCameraSave, handleCommand,
    handleFallAngleLimitChange,
    handleHeightCommandApply, handleJointCommandApply, handleLegAssistChange, handleModeChange,
    handleSpeedChange, handleStopDisarm, handlePostureCalibration, handleWifiAction,
    legAssist, legSpeed, mode, setCameraUrl, speed, status,
  } = dashboard;
  const trace = useHipHistory(poseFeed.status);
  const live = dashboardStatus.cloudSignal === "live" && dashboardStatus.online;
  const supportProps = { supported, setSupported, supportDisabled, configBlock };

  return (
    <div className="app workspace-app">
      <a className="skip-link" href="#workspace-content">Skip to controls</a>
      <Header
        armed={live ? dashboardStatus.balancingEnabled : null}
        holding={live && dashboardStatus.standingEnabled}
        emergencyStopActive={live && dashboardStatus.emergencyStopActive}
        theme={theme}
        onThemeToggle={handleThemeToggle}
        online={live}
        user={authUser}
        onSignOut={handleSignOut}
        onOpenWebMcp={() => setIsWebMcpOpen(true)}
        toolCount={webmcp?.tools.length}
        navigation={<DashboardNavigation activeSection={activeSection} onSectionChange={openSection} />}
        preview={preview}
      />

      <main className="dashboard-shell">
        {preview && demoBar ? demoBar : <EmergencyStop active={live && dashboardStatus.emergencyStopActive} onDisarm={handleStopDisarm}
          feedback={stopMessage || (pendingArm(status) ? "Previous Balance request · confirm All off" : "")} preview={preview} pending={status.commandPending && !!stopMessage} />}

        <div id="workspace-content" className="workspace-content" tabIndex={-1}>
          <section className="workspace-view" id="view-control" role="tabpanel" aria-labelledby="tab-control" hidden={activeSection !== "control"}>
            <div className="operator-layout command-layout">
              <ControlPanel {...supportProps} status={dashboardStatus} feedback={commandFeedback}
                onCommand={handleCommand} onTelemetry={() => openSection("telemetry")} onPosture={() => openSection("posture")} speed={speed}
                onSpeedChange={handleSpeedChange} mode={mode} onModeChange={handleModeChange} />
              <AttitudePanel status={dashboardStatus} poseFeed={poseFeed} active={activeSection === "control"}
                onTelemetry={() => openSection("telemetry")} />
            </div>
          </section>

          <section className="workspace-view" id="view-posture" role="tabpanel" aria-labelledby="tab-posture" hidden={activeSection !== "posture"}>
            <div className="workspace-two-column">
              <section className="panel posture-panel" aria-label="Body height and leg assistance">
                <div className="panel-heading"><div><span className="section-kicker">Posture</span><h2>Leg controls</h2></div><MoveVertical size={20} aria-hidden="true" /></div>
                <ServoControls {...supportProps}
                  legAssist={legAssist} onCommands={() => openSection("control")} legSpeed={legSpeed}
                  status={dashboardStatus} onHeightCommandApply={handleHeightCommandApply}
                  onLegAssistChange={handleLegAssistChange} onPostureCalibration={handlePostureCalibration}
                  onJointCommandApply={handleJointCommandApply} onStopDisarm={handleStopDisarm}
                />
              </section>
              <RobotPosePanel status={poseFeed.status} controller={dashboardStatus} poseFeed={poseFeed} active={activeSection === "posture"} />
            </div>
          </section>

          <section className="workspace-view" id="view-telemetry" role="tabpanel" aria-labelledby="tab-telemetry" hidden={activeSection !== "telemetry"}>
            <div className="operator-layout telemetry-layout">
              <StatusGrid status={dashboardStatus} speed={speed} />
              <div className="operator-column">
                {activeSection === "telemetry" && <HipHistory {...trace} status={poseFeed.status} />}
                <button type="button" className="workspace-shortcut" aria-expanded={showReplay} onClick={() => setShowReplay(!showReplay)}>
                  <span className="shortcut-icon"><MoveVertical size={18} /></span>
                  <span><strong>{showReplay ? "Close offline review" : "Inspect recorded leg test"}</strong>
                    <small>7 encoder samples · CAD viewer · MuJoCo trials</small></span>
                  <ArrowUpRight size={17} />
                </button>
                <ActivityLog entries={activityEntries} />
              </div>
            </div>
            {showReplay && activeSection === "telemetry" && <Suspense fallback={<p>Loading recording…</p>}><ReviewLab focusOnLoad /></Suspense>}
          </section>

          <section className="workspace-view" id="view-connections" role="tabpanel" aria-labelledby="tab-connections" hidden={activeSection !== "connections"}>
            <div className="workspace-two-column connections-layout">
              <WifiSetupPanel configBlock={configBlock} onWifiAction={handleWifiAction} status={dashboardStatus} />
              <div className="camera-workspace">
                <section className="panel camera-option">
                  <div className="op-heading"><div><span className="op-kicker">Optional video</span><h2>Camera feed</h2></div></div>
                  <div className="camera-entry">
                    <Camera size={28} strokeWidth={1.5} aria-hidden="true" />
                    <strong>{preview ? "Video unavailable in preview" : cameraOpen ? "Viewer open" : "Viewer closed"}</strong>
                    <p className="op-sub">Video is separate from balance. The camera stays disconnected until you open the viewer.</p>
                    <button type="button" className="op-button" onClick={() => setCameraOpen(!cameraOpen)} aria-expanded={cameraOpen} disabled={preview}>
                      {cameraOpen ? "Close viewer" : "Open viewer"}</button>
                  </div>
                </section>
                {!preview && activeSection === "connections" && cameraOpen && (
                  <Suspense fallback={<div className="panel loading-panel" role="status">Opening camera controls…</div>}>
                    <CameraPanel cameraUrl={cameraUrl} onCameraUrlChange={setCameraUrl} onSave={handleCameraSave} />
                  </Suspense>
                )}
              </div>
            </div>
          </section>

          <section className="workspace-view" id="view-tuning" role="tabpanel" aria-labelledby="tab-tuning" hidden={activeSection !== "tuning"}>
            <div className="workspace-two-column">
              <SafetyControlPanel configBlock={configBlock}
                balanceTuning={balanceTuning} fallAngleLimitDeg={fallAngleLimitDeg}
                isBalancing={dashboardStatus.balancingEnabled}
                onApplyBalanceTuning={handleBalanceTuningApply}
                onFallAngleLimitChange={handleFallAngleLimitChange} status={dashboardStatus}
              />
              <section className="panel workspace-guide" aria-labelledby="tuning-guide-heading">
                <span className="section-kicker">Controller settings</span>
                <h2 id="tuning-guide-heading">Verify each change</h2>
                <p>Turn outputs off. Change one setting at a time and check that the ESP32 reports the new value. A saved request isn’t confirmation.</p>
                <div className="guide-footnote"><CircleHelp size={18} aria-hidden="true" /><span>A higher fall cutoff is not a balance fix. It allows wheel motion at a larger lean angle.</span></div>
                <button className="guide-link" type="button" onClick={() => openSection("telemetry")}>View telemetry<ArrowUpRight size={17} aria-hidden="true" /></button>
              </section>
            </div>
          </section>
        </div>

      </main>

      {!preview && isWebMcpOpen ? (
        <Suspense fallback={<div className="console-loading" role="status">Opening agent console…</div>}>
          <WebMcpConsole isOpen onClose={closeWebMcp} tools={webmcp.tools} executionLogs={webmcp.executionLogs} executeTool={webmcp.executeTool} />
        </Suspense>
      ) : null}
    </div>
  );
}
