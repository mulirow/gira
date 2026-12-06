import { render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { expect, test } from "vitest";
import { Toaster } from "@/components/ui/sonner";

test("toasts ficam no topo para não cobrir botões de ação no fim da página", async () => {
  const { container } = render(<Toaster />);
  toast.success("Feito");
  expect((await screen.findAllByText("Feito")).length).toBeGreaterThan(0);
  const toaster = container.ownerDocument.querySelector("[data-sonner-toaster]");
  expect(toaster).toHaveAttribute("data-y-position", "top");
});
