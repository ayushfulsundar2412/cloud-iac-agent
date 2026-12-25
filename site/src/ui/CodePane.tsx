interface Props {
  title: string;
  code: string;
  className?: string;
}

/** Read-only code with line numbers. Text is rendered as plain text, never as markup. */
export function CodePane({ title, code, className = "" }: Props) {
  const lines = code.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  return (
    <figure className={`border border-line/40 bg-prussian ${className}`}>
      <figcaption className="flex items-center justify-between border-b border-line/40 px-3 py-1.5 text-[11px] uppercase tracking-widest text-line">
        <span className="truncate">{title}</span>
        <span>{lines.length} lines</span>
      </figcaption>
      <pre tabIndex={0} aria-label={`${title}, ${lines.length} lines`} className="code-lines max-h-[32rem] overflow-auto py-2 text-[13px] leading-6">
        {lines.map((line, i) => (
          <span
            key={i}
            className={`code-line block px-3 whitespace-pre ${line.trimStart().startsWith("#") ? "text-line" : "text-paper"}`}
          >
            {line || " "}
          </span>
        ))}
      </pre>
    </figure>
  );
}
