// The home's first screen: the platform kit's HeroTool (one compact tool
// title above the workbench) with the workbench itself as its child. The
// design direction's hero rule for this route is "one compact single-line
// tool title; no eyebrow, badge, picture or lede above the tool", so the
// title is the page's frozen h1 and nothing else sits above the tool.
// `ui` is the page's tool chrome strings — the workbench reads every word
// (drop title, hints, errors) from it, so the host page must pass them.
import { HeroTool as HeroToolBlock } from "./Layout";
import BlurTool from "./native/BlurTool";
import type { UiStrings } from "../lib/ui-strings";

type Props = { content: Record<string, unknown>; ui: UiStrings };

export default function HeroTool({ content, ui }: Props) {
  const h1 = typeof content.h1 === "string" ? content.h1 : "";
  return (
    <HeroToolBlock title={h1} id="tool" className="hero-tool">
      {typeof content.toolHint === "string" ? (
        <p className="tool-hint">{content.toolHint}</p>
      ) : null}
      <BlurTool ui={ui} />
    </HeroToolBlock>
  );
}
