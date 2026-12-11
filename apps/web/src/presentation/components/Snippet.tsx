import type { ReactNode } from "react";
import type { SnippetPart } from "../../domain/search/snippet";
import { Spoiler } from "./Spoiler";

const shown = (part: SnippetPart, key: number): ReactNode =>
  part.match ? <mark key={key}>{part.text}</mark> : <span key={key}>{part.text}</span>;

/** A snippet: matches marked, spoilers blurred (one `Spoiler` for parts that follow one another). */
export function Snippet({ parts }: { parts: readonly SnippetPart[] }) {
  const content: ReactNode[] = [];
  let hidden: ReactNode[] = [];
  const endHidden = () => {
    if (hidden.length === 0) return;
    content.push(<Spoiler key={`hidden-${String(content.length)}`}>{hidden}</Spoiler>);
    hidden = [];
  };
  parts.forEach((part, index) => {
    if (part.hidden) {
      hidden.push(shown(part, index));
    } else {
      endHidden();
      content.push(shown(part, index));
    }
  });
  endHidden();
  return <p className="search-snippet">{content}</p>;
}
