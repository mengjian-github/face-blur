"use client";

import type { NativeRouteProps } from "./registry";
import DocPage from "./DocPage";

export default function PrivacyPage(props: NativeRouteProps) {
  return <DocPage content={props.content} config={props.config} />;
}
