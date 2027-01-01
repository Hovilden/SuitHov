import { CodeXml, Grid2x2, Laptop, Monitor, Smartphone, Terminal } from "@keyline-icons/react";

export function PlatformIcon({ platform, size = 16 }: { platform: string; size?: number }) {
  switch (platform) {
    case "windows":
      return <Monitor size={size} aria-hidden="true" />;
    case "android":
      return <Smartphone size={size} aria-hidden="true" />;
    case "linux":
      return <Terminal size={size} aria-hidden="true" />;
    case "macos":
      return <Laptop size={size} aria-hidden="true" />;
    case "source":
      return <CodeXml size={size} aria-hidden="true" />;
    default:
      return <Grid2x2 size={size} aria-hidden="true" />;
  }
}
