import React, { useEffect, useState } from "react";
import { Sun, Moon } from "lucide-react";

// One theme toggle for the sidebar, mobile header and Home header, so every
// surface offers the same control with the same saved-preference behavior.
export default function ThemeToggle({ className = "" }) {
  const [darkTheme, setDarkTheme] = useState(
    () => typeof document !== "undefined" && document.documentElement.classList.contains("dark"));
  useEffect(() => {
    const sync = () => setDarkTheme(document.documentElement.classList.contains("dark"));
    sync();
    window.addEventListener("ifund-theme-changed", sync);
    return () => window.removeEventListener("ifund-theme-changed", sync);
  }, []);
  function toggleTheme() {
    const next = !document.documentElement.classList.contains("dark");
    try { localStorage.setItem("ifund-theme", next ? "dark" : "light"); } catch { /* storage unavailable */ }
    document.documentElement.classList.toggle("dark", next);
    document.documentElement.style.colorScheme = next ? "dark" : "light";
    setDarkTheme(next);
    window.dispatchEvent(new Event("ifund-theme-changed"));
  }
  return <button type="button" onClick={toggleTheme} aria-pressed={darkTheme}
    className={className}
    aria-label={darkTheme ? "Switch to light theme" : "Switch to dark theme"}
    title={darkTheme ? "Light theme" : "Dark theme"}>
    {darkTheme ? <Sun className="h-5 w-5" aria-hidden="true" /> : <Moon className="h-5 w-5" aria-hidden="true" />}
  </button>;
}
