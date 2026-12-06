import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { QueryStatus } from "@/components/query-status";

const props = { loadingLabel: "Carregando", errorTitle: "Falhou" };

test("mostra o carregamento", () => {
  render(<QueryStatus query={{ isPending: true, isError: false, refetch: vi.fn() }} {...props} />);
  expect(screen.getByRole("status", { name: "Carregando" })).toBeInTheDocument();
});

test("mostra o erro e refaz a consulta ao tentar novamente", async () => {
  const refetch = vi.fn();
  render(<QueryStatus query={{ isPending: false, isError: true, refetch }} {...props} />);
  expect(screen.getByRole("alert")).toHaveTextContent("Falhou");
  await userEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
  expect(refetch).toHaveBeenCalledOnce();
});

test("não renderiza nada quando há dados", () => {
  const { container } = render(<QueryStatus query={{ isPending: false, isError: false, refetch: vi.fn() }} {...props} />);
  expect(container).toBeEmptyDOMElement();
});
