/**
 * Question text. Only `code` spans and line breaks are formatting: asterisks, carets and dollar
 * signs are part of the question ("2 * 10^5"), which a Markdown renderer would swallow.
 */
export function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, i) => (
        // Lines of one fixed string never reorder.
        <p key={i}>
          {line
            .split(/(`[^`]+`)/)
            .map((part, j) =>
              part.length > 2 && part.startsWith("`") && part.endsWith("`") ? (
                <code key={j}>{part.slice(1, -1)}</code>
              ) : (
                part
              ),
            )}
        </p>
      ))}
    </>
  );
}
