"use client";

import type { NativeRouteProps } from "./registry";
import DocPage from "./DocPage";
import ContactForm from "./ContactForm";

export default function ContactPage(props: NativeRouteProps) {
  return (
    <DocPage
      content={props.content}
      config={props.config}
      extra={<ContactForm />}
    />
  );
}
