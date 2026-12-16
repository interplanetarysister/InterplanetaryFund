import { Link } from "react-router-dom";
import { Sparkles } from "lucide-react";
import { analysisHref } from "@/lib/campaignAnalysisReport.mjs";
import "@/styles/analysis-report.css";

// One-click entry to the analysis report (UX Slice 2): color-coded,
// obviously clickable, 44px target.
export default function AnalyzeButton({ kind = "campaign", id, label = "Analyze" }) {
  return <Link to={analysisHref(kind, id)}
    className="analysis-analyze-button inline-flex min-h-11 items-center gap-2 rounded-xl px-4 font-semibold">
    <Sparkles className="h-4 w-4" aria-hidden="true" /> {label}
  </Link>;
}
