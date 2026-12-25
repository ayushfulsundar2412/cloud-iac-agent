import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from "react";

type Variant = "primary" | "ghost";
const BASE =
  "inline-flex items-center gap-2 border px-4 py-2 font-mono text-xs font-bold uppercase tracking-[0.18em] transition-colors active:translate-y-px";
const VARIANT: Record<Variant, string> = {
  primary: "border-line bg-line text-prussian hover:bg-paper hover:border-paper",
  ghost: "border-line/60 text-paper hover:bg-line/15 hover:border-line",
};

export function Button({ variant = "primary", className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type="button" className={`${BASE} ${VARIANT[variant]} ${className}`} {...rest} />;
}

/** Same look as a button, for a router <Link>. */
export function linkButtonClass(variant: Variant = "ghost", className = ""): string {
  return `${BASE} ${VARIANT[variant]} ${className}`;
}

export function LinkButton({ variant = "ghost", className = "", ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: Variant }) {
  return <a className={`${BASE} ${VARIANT[variant]} ${className}`} {...rest} />;
}
