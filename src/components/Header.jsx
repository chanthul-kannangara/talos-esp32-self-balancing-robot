import { Bot, ChevronDown, LogOut, Shield, ShieldAlert, UserRound, Wifi, WifiOff } from "lucide-react";
import { useEffect, useRef } from "react";
import ThemeToggle from "./ThemeToggle";
import StudioMark from "./StudioMark";

export default function Header({ armed, holding, emergencyStopActive, onOpenWebMcp, onSignOut, onThemeToggle, online, theme, toolCount, user, navigation, preview }) {
  const accountRef = useRef(null);

  useEffect(() => {
    function closeOutside(event) {
      if (accountRef.current && !accountRef.current.contains(event.target)) accountRef.current.open = false;
    }
    function closeOnEscape(event) {
      if (event.key === "Escape" && accountRef.current?.open) {
        accountRef.current.open = false;
        accountRef.current.querySelector("summary").focus();
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  return (
    <header className="topbar">
      <StudioMark heading />
      {navigation}
      <div className="topbar__actions">
        <div className={`safety-pill ${emergencyStopActive ? "is-emergency" : armed ? "is-armed" : ""}`}>
          {emergencyStopActive ? <ShieldAlert size={14} aria-hidden="true" /> : <Shield size={14} aria-hidden="true" />}
          <span>{!online ? "State unknown" : emergencyStopActive ? "Stop active" : armed ? "Balance on" : holding ? "Leg hold" : armed === false && holding === false ? "Disarmed" : "State unknown"}</span>
        </div>
        {!preview && <div className={online ? "connection-pill is-online" : "connection-pill"} role="status"
          aria-label={online ? "Robot connected" : "Robot offline"}>
          {online ? <Wifi size={15} aria-hidden="true" /> : <WifiOff size={15} aria-hidden="true" />}
          <span>{online ? "Online" : "Offline"}</span>
        </div>}
        <span className="topbar-divider" aria-hidden="true" />
        <ThemeToggle theme={theme} onToggle={onThemeToggle} />
        {!preview && <details className="account-menu" ref={accountRef}>
          <summary aria-label="Account and agent tools"><UserRound size={17} aria-hidden="true" /><ChevronDown size={12} aria-hidden="true" /></summary>
          <div className="account-popover">
            <div className="account-popover__identity"><span>Signed in as</span><strong>{user?.email || "TALOS operator"}</strong></div>
            <button type="button" onClick={() => { accountRef.current.open = false; accountRef.current.querySelector("summary").focus(); onOpenWebMcp(); }}><Bot size={17} aria-hidden="true" /><span>Agent console<small>WebMCP · {toolCount || 11} tools</small></span><span className="account-key">AI</span></button>
            <button type="button" onClick={onSignOut}><LogOut size={17} aria-hidden="true" /><span>Sign out</span></button>
          </div>
        </details>}
      </div>
    </header>
  );
}
