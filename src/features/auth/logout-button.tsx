import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { logoutAction } from "@/features/auth/actions";

export function LogoutButton({
  className,
  variant = "outline",
}: {
  className?: string;
  variant?: "outline" | "ghost";
}) {
  return (
    <form action={logoutAction}>
      <Button type="submit" variant={variant} className={className}>
        <LogOut className="mr-2 size-4" />
        Logout
      </Button>
    </form>
  );
}
