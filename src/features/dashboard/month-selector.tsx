"use client";

import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function MonthSelector({
  basePath,
  selectedMonth,
  id = "month-selector",
}: {
  basePath: string;
  selectedMonth: string;
  id?: string;
}) {
  const router = useRouter();

  return (
    <div className="space-y-1 sm:w-44">
      <Label htmlFor={id}>Month</Label>
      <Input
        id={id}
        type="month"
        value={selectedMonth}
        onChange={(e) => {
          if (e.target.value) {
            router.push(`${basePath}?month=${e.target.value}`);
          }
        }}
      />
    </div>
  );
}
