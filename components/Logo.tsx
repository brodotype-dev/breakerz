import Image from "next/image";

type Variant = "mark" | "wordmark" | "lockup" | "icon" | "slab";
type Theme = "auto" | "dark" | "light";
type IconTheme = "brand" | "dark" | "green" | "light";

type LogoProps = {
  variant?: Variant;
  theme?: Theme;
  iconTheme?: IconTheme;
  width?: number;
  height?: number;
  className?: string;
  priority?: boolean;
};

function markSrc(theme: Theme) {
  return theme === "light" ? "/brand/mark-light.svg" : "/brand/mark.svg";
}

function wordmarkSrc(theme: Theme) {
  return theme === "light" ? "/brand/wordmark-light.svg" : "/brand/wordmark.svg";
}

function iconSrc(t: IconTheme) {
  return `/brand/icon-${t}.svg`;
}

/**
 * The icon's two surface variants.
 *
 * NAMING TRAP: for the wordmark, "light" means the asset FOR light
 * backgrounds (near-black ink). The icon-*.svg files use the opposite
 * convention — icon-light.svg is a near-WHITE tile, i.e. for dark
 * backgrounds. Rather than derive from a name that means two things, these
 * two are spelled out by the surface they sit on.
 *
 * icon-brand.svg's #414A54 tile was built against the dark palette (see
 * og-card.svg, which is composed entirely of dark-theme tokens with it
 * slotted among them). The app's default theme moved to light in #252 and
 * the mark did not follow: it scores 8.63:1 on --bg light but 2.08:1 on
 * --bg dark, where the tile all but vanishes and leaves a floating white B.
 * Admin runs on data-theme="dark", so that was every admin page.
 *
 * The brand value itself is unchanged — only which surface it is used on.
 */
const ICON_ON_LIGHT = "/brand/icon-brand.svg";
const ICON_ON_DARK = "/brand/icon-on-dark.svg";

function iconVariantsFor(
  theme: Theme,
  explicit?: IconTheme,
): { src: string; cls?: string }[] {
  if (explicit) return [{ src: iconSrc(explicit) }];
  if (theme === "dark") return [{ src: ICON_ON_DARK }];
  if (theme === "light") return [{ src: ICON_ON_LIGHT }];
  return [
    { src: ICON_ON_LIGHT, cls: "logo-on-light" },
    { src: ICON_ON_DARK, cls: "logo-on-dark" },
  ];
}

function slabSrc(theme: Theme) {
  return theme === "light" ? "/brand/slab-icon-light.svg" : "/brand/slab-icon.svg";
}

/**
 * Which asset(s) to render. An explicit theme renders one image. "auto"
 * renders BOTH and lets CSS show the one matching the nearest theme scope
 * (.logo-on-light / .logo-on-dark in globals.css) — an <img> can't be
 * recolored by CSS variables, and admin stays dark inside a light app.
 *
 * Naming: the "light" asset is the one FOR light backgrounds (near-black
 * ink, e.g. wordmark-light.svg is #231f20); the default asset is white.
 */
function themesFor(theme: Theme): { asset: Theme; cls?: string }[] {
  if (theme !== "auto") return [{ asset: theme }];
  return [
    { asset: "light", cls: "logo-on-light" },
    { asset: "dark", cls: "logo-on-dark" },
  ];
}

const DEFAULTS = {
  mark: { width: 32, height: 32 },
  wordmark: { width: 140, height: 28 },
  lockup: { width: 200, height: 40 },
  icon: { width: 40, height: 40 },
  slab: { width: 25, height: 32 },
};

export function Logo({
  variant = "wordmark",
  theme = "auto",
  iconTheme,
  width,
  height,
  className,
  priority,
}: LogoProps) {
  if (variant === "lockup") {
    const h = height ?? DEFAULTS.lockup.height;
    return (
      <span
        className={className}
        style={{ display: "inline-flex", alignItems: "center", gap: h * 0.3, height: h }}
      >
        {iconVariantsFor(theme, iconTheme).map(({ src, cls }) => (
          <Image
            key={src}
            src={src}
            alt=""
            width={h}
            height={h}
            priority={priority}
            aria-hidden
            className={cls}
            style={{ height: h, width: h }}
          />
        ))}
        {themesFor(theme).map(({ asset, cls }) => (
          <Image
            key={asset}
            src={wordmarkSrc(asset)}
            alt="BreakIQ"
            width={Math.round(h * 4.92)}
            height={h}
            priority={priority}
            className={cls}
            style={{ height: h * 0.62, width: "auto" }}
          />
        ))}
      </span>
    );
  }

  if (variant === "icon") {
    const dims = DEFAULTS.icon;
    return (
      <>
        {iconVariantsFor(theme, iconTheme).map(({ src, cls }) => (
          <Image
            key={src}
            src={src}
            alt="BreakIQ"
            width={width ?? dims.width}
            height={height ?? dims.height}
            className={[className, cls].filter(Boolean).join(" ")}
            priority={priority}
          />
        ))}
      </>
    );
  }

  const dims = DEFAULTS[variant];
  const srcFor = (t: Theme) =>
    variant === "mark"
      ? markSrc(t)
      : variant === "slab"
        ? slabSrc(t)
        : wordmarkSrc(t);
  return (
    <>
      {themesFor(theme).map(({ asset, cls }) => (
        <Image
          key={asset}
          src={srcFor(asset)}
          alt="BreakIQ"
          width={width ?? dims.width}
          height={height ?? dims.height}
          className={[className, cls].filter(Boolean).join(" ")}
          priority={priority}
        />
      ))}
    </>
  );
}
