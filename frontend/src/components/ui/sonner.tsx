import { Toaster as Sonner, type ToasterProps } from "sonner";
// Bundled stylesheet: the <style> sonner injects at runtime is blocked by the CSP (no inline styles).
import "sonner/dist/styles.css";

function Toaster(props: ToasterProps) {
  // Top of the screen: at the bottom, stacked toasts cover the action buttons at the end of a page on phones.
  return <Sonner theme="light" position="top-center" visibleToasts={2} className="toaster group" {...props} />;
}

export { Toaster };
