import { ArrowUpRight, Eye, EyeOff, Pause, Play, ShieldCheck } from "lucide-react";
import { lazy, Suspense, useCallback, useState } from "react";
import { getAuthErrorMessage, resetPassword, signInWithEmail } from "../services/authApi";
import ThemeToggle from "./ThemeToggle";
import StudioMark from "./StudioMark";
import RobotDiagram from "./RobotDiagram";

const RobotModel = lazy(() => import("./RobotModel"));

export default function LoginPage({ theme, onThemeToggle }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busyAction, setBusyAction] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [animationPaused, setAnimationPaused] = useState(false);

  const runAuthAction = useCallback(async (actionName, action) => {
    setBusyAction(actionName);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (authError) {
      setError(getAuthErrorMessage(authError));
    } finally {
      setBusyAction("");
    }
  }, []);

  const handleEmailSignIn = useCallback(
    (event) => {
      event.preventDefault();
      runAuthAction("email", () => signInWithEmail(email, password));
    },
    [email, password, runAuthAction],
  );

  const handlePasswordReset = useCallback(() => {
    if (!email.trim()) {
      setError("Enter your email first, then click reset password.");
      return;
    }
    runAuthAction("reset", async () => {
      await resetPassword(email);
      setMessage("If the address is registered, check its inbox for a reset link.");
    });
  }, [email, runAuthAction]);

  const isBusy = Boolean(busyAction);

  return (
    <main className="auth-shell auth-shell--workspace">
      <header className="auth-topbar">
        <StudioMark />
        <span className="studio-caption">Robot workspace</span>
        <div className="auth-topbar__actions"><ThemeToggle theme={theme} onToggle={onThemeToggle} /></div>
      </header>
      <div className="auth-layout">
        <section className="auth-intro" aria-labelledby="welcome-heading">
          <div className="auth-intro__copy">
            <h2 id="welcome-heading">Balance <span>in motion.</span></h2>
          </div>
          <div className={`auth-robot-stage ${animationPaused ? "is-paused" : ""}`}>
            <Suspense fallback={<RobotDiagram animated={!animationPaused} extension={40} />}>
              <RobotModel paused={animationPaused} />
            </Suspense>
            <span className="auth-robot-caption">3D preview · Assem1</span>
            <button className="animation-toggle" type="button" onClick={() => setAnimationPaused((paused) => !paused)} aria-label={animationPaused ? "Play robot animation" : "Pause robot animation"} aria-pressed={animationPaused}>
              {animationPaused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
            </button>
          </div>
        </section>
        <section className="auth-card" aria-labelledby="auth-heading">
          <div className="auth-panel">
            <div className="auth-copy">
              <span className="auth-lock">
                <ShieldCheck size={14} aria-hidden="true" strokeWidth={2} />
                Operator access
              </span>
              <h1 id="auth-heading">Sign in</h1>
              <p>Use your dashboard account to access the robot.</p>
            </div>

            <form className="auth-form" onSubmit={handleEmailSignIn}>
              <label htmlFor="login-email">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@example.com"
                required
              />

              <label htmlFor="login-password">
                Password
              </label>
              <div className="password-entry">
                <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••"
                required
                />
                <button type="button" aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword(!showPassword)}>
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>

              {error ? <p role="alert" className="auth-alert auth-alert--error">{error}</p> : null}
              {message ? <p role="status" className="auth-alert auth-alert--success">{message}</p> : null}

              <button className="auth-submit" type="submit" disabled={isBusy}>
                {busyAction === "email" ? "Signing in…" : "Open workspace"}
                <ArrowUpRight size={17} aria-hidden="true" />
              </button>
            </form>

            <button
              className="auth-link-button"
              type="button"
              disabled={isBusy}
              onClick={handlePasswordReset}
            >
              Reset password
            </button>
          </div>
        </section>
      </div>
      <footer className="auth-footer"><span>Talos One · Two-wheel balancing robot</span><span>ESP32 control station</span></footer>
    </main>
  );
}
