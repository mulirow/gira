import { useQueryClient } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { authClient } from "./auth-client";

export function SignOutButton(props: Omit<ComponentProps<typeof Button>, "onClick" | "children">) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  async function signOut() {
    try {
      const result = await authClient.signOut();
      if (result.error) return;
    } catch {
      return;
    }
    queryClient.clear();
    void navigate("/login", { replace: true });
  }

  return (
    <Button variant="ghost" {...props} onClick={() => void signOut()}>
      Sair
    </Button>
  );
}
