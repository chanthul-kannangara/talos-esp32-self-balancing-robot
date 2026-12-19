import { useState } from "react";
import { createRoot } from "react-dom/client";
import "../src/styles/global.css";
import "../src/styles/workspace.css";
import "../src/styles/console.css";
import "../src/styles/studio.css";
import ReviewLab from "../src/components/ReviewLab";
import StudioMark from "../src/components/StudioMark";
import ThemeToggle from "../src/components/ThemeToggle";

function FieldReview() {
  const [theme, setTheme] = useState("light");
  function toggle() {
    const next = theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    setTheme(next);
  }
  return <main className="field-review">
    <header className="review-title">
      <div className="review-brand">
        <StudioMark />
        <span className="op-pill">Offline lab</span>
      </div>
      <ThemeToggle theme={theme} onToggle={toggle} />
    </header>
    <h1>Balance &amp; linkage</h1>
    <p className="review-caption">Compare simulated starts, move the CAD assembly or replay seven recorded hip readings. This file runs locally with no robot, USB or Firebase connection.</p>
    <ReviewLab initialMode="trials" />
    <footer><span>13 Dec 2026 · Assem1 · 85 mm wheels</span><span>Simulation is not hardware validation.</span></footer>
  </main>;
}

createRoot(document.getElementById("root")).render(<FieldReview />);
