import { foldChatText } from "@/lib/chatFold.mjs";

// Long chat/analysis text: few words first, tap to expand the rest.
// Uses native <details> so it works with touch, keyboard and screen
// readers without extra state.
export default function FoldedText({ text, label = "Read full analysis", className = "" }) {
  const { folded, preview, full } = foldChatText(text);
  if (!folded)
    return <p className={"whitespace-pre-wrap break-words leading-relaxed " + className}>{full}</p>;
  return <div className={className}>
    <p className="whitespace-pre-wrap break-words leading-relaxed">{preview}</p>
    <details className="mt-1">
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-cyan-800 underline dark:text-cyan-300">
        {label}
      </summary>
      <p className="whitespace-pre-wrap break-words leading-relaxed">{full}</p>
    </details>
  </div>;
}
