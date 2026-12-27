import { ZoneFocus } from "@/components/charts/ZoneFocus"

/** A zone row pressed lights its stretches on the screen's heart-rate chart. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <ZoneFocus>{children}</ZoneFocus>
}
