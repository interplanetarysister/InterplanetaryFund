import React, { useRef } from "react";
import { haptic } from "@/lib/haptics";

// Slide-to-choose fee cover (Mikki 2026-12-20): replaces the typed
// cover amount everywhere. Range $0..full computed fee, step $0.01
// (1 cent), pre-selected at the full fee (choice null = full). The
// live covering amount and the itemized total update in the summary
// below it. Keyboard: native range arrows/Home/End; aria-valuetext
// speaks dollars. 44px+ touch height via .ifund-fueling-slider.
export default function FeeCoverSlider({ suggestedFee, coverCents, disabled, onChoose, labelClassName = "block text-sm font-semibold text-slate-900", mutedClassName = "text-slate-600" }) {
  const lastHaptic = useRef(0);
  if (suggestedFee === null || suggestedFee === undefined || suggestedFee <= 0) return null;
  const value = coverCents ?? suggestedFee;
  return (
    <label className={labelClassName}>Slide to choose fee cover
      <input type="range" min="0" max={suggestedFee} step="1" disabled={disabled}
        aria-label="PayPal fees and handling cover amount, slide from zero to the full fee"
        aria-valuetext={`$${(value / 100).toFixed(2)} of $${(suggestedFee / 100).toFixed(2)}`}
        className="ifund-fueling-slider w-full" value={value}
        onChange={e => {
          const next = Number(e.target.value);
          onChoose(next);
          const now = Date.now();
          if ((next === 0 || next === suggestedFee) && now - lastHaptic.current > 150) {
            lastHaptic.current = now;
            haptic(8);
          }
        }} />
      <span className={`mt-1 flex justify-between text-xs font-normal ${mutedClassName}`}>
        <span>$0.00</span>
        <span className="tabular-nums" aria-live="polite">Covering ${(value / 100).toFixed(2)}</span>
        <span className="tabular-nums">${(suggestedFee / 100).toFixed(2)}</span>
      </span>
      <span className={`mt-1 block text-xs font-normal ${mutedClassName}`}>Slide to cover any part of the fee, down to $0.00. No typing needed.</span>
    </label>
  );
}
