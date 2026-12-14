import Markdown, { type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import "./markdown.css";

const remarkPlugins: Options["remarkPlugins"] = [remarkGfm];

const components: Components = {
  // A link into the repository (docs/release.md) leads nowhere from the app:
  // only a web address stays a link, opened outside.
  a({ node, href, children, ...props }) {
    if (href === undefined || !/^https?:\/\//i.test(href)) return <>{children}</>;
    return (
      <a {...props} href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  },
};

/**
 * What is new in a version (CHANGELOG.md's Markdown), rendered plainly: no
 * HTML, tags or spoilers, which belong to conspects.
 */
export function ReleaseNotesView({ markdown }: { markdown: string }) {
  return (
    <div className="markdown release-notes">
      <Markdown remarkPlugins={remarkPlugins} components={components} skipHtml>
        {markdown}
      </Markdown>
    </div>
  );
}
