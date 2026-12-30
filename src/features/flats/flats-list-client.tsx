"use client";

import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createFlatAction } from "@/features/flats/actions";
import type { FlatListItem } from "@/features/flats/queries";
import type { ActionResult } from "@/features/flats/service";
import { formatInr } from "@/lib/money";

type FilterMode = "all" | "active" | "inactive" | "vacant";

const initialActionState: ActionResult = { ok: false };

function StatusBadge({ flat }: { flat: FlatListItem }) {
  if (!flat.isActive) {
    return <Badge variant="secondary">Inactive</Badge>;
  }
  if (!flat.residentName) {
    return <Badge variant="outline">Vacant</Badge>;
  }
  return <Badge>Occupied</Badge>;
}

export function FlatsListClient({ flats }: { flats: FlatListItem[] }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterMode>("all");
  const [addOpen, setAddOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);

  const [createState, createFormAction, isCreating] = useActionState(
    async (prev: ActionResult, formData: FormData) => {
      const result = await createFlatAction(prev, formData);
      if (result.ok && result.message) {
        setNotice(result.message);
        setAddOpen(false);
        setFormKey((k) => k + 1);
      }
      return result;
    },
    initialActionState,
  );

  const filteredFlats = useMemo(() => {
    const query = search.trim().toLowerCase();

    return flats.filter((flat) => {
      if (filter === "active" && !flat.isActive) return false;
      if (filter === "inactive" && flat.isActive) return false;
      if (filter === "vacant" && (!flat.isActive || flat.residentName !== null)) {
        return false;
      }

      if (!query) return true;

      return (
        flat.flatNumber.toLowerCase().includes(query) ||
        (flat.residentName?.toLowerCase().includes(query) ?? false) ||
        (flat.residentMobile?.toLowerCase().includes(query) ?? false)
      );
    });
  }, [flats, filter, search]);

  const filterButtons: Array<{ value: FilterMode; label: string }> = [
    { value: "all", label: "All" },
    { value: "active", label: "Active" },
    { value: "inactive", label: "Inactive" },
    { value: "vacant", label: "Vacant" },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Flats</h1>
          <p className="text-sm text-muted-foreground">
            Manage flats and current residents.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => {
            setNotice(null);
            setFormKey((k) => k + 1);
            setAddOpen(true);
          }}
        >
          <Plus className="mr-2 size-4" />
          Add flat
        </Button>
      </div>

      {notice ? (
        <p
          role="status"
          className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground"
        >
          {notice}
        </p>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search flat number, resident, or mobile"
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {filterButtons.map((item) => (
            <Button
              key={item.value}
              type="button"
              size="sm"
              variant={filter === item.value ? "default" : "outline"}
              onClick={() => setFilter(item.value)}
            >
              {item.label}
            </Button>
          ))}
        </div>
      </div>

      {filteredFlats.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {flats.length === 0
              ? "No flats added yet. Click Add flat to add the first one."
              : "No flats match your search or filter."}
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Mobile cards */}
          <div className="grid gap-3 md:hidden">
            {filteredFlats.map((flat) => (
              <Card key={flat.id}>
                <CardContent className="space-y-3 pt-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-base font-semibold">
                        Flat {flat.flatNumber}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {flat.residentName ?? "No current resident"}
                      </p>
                    </div>
                    <StatusBadge flat={flat} />
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <p className="text-xs text-muted-foreground">Mobile</p>
                      <p>{flat.residentMobile || "—"}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">
                        Monthly amount
                      </p>
                      <p className="font-medium">
                        {formatInr(flat.monthlyAmount)}
                      </p>
                    </div>
                  </div>

                  <Link
                    href={`/admin/flats/${flat.id}`}
                    className={buttonVariants({
                      variant: "outline",
                      size: "sm",
                      className: "w-full",
                    })}
                  >
                    Manage
                  </Link>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Desktop table */}
          <div className="hidden overflow-x-auto rounded-lg border border-border bg-card md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-muted/50 text-xs font-medium text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Flat</th>
                  <th className="px-4 py-3">Resident</th>
                  <th className="px-4 py-3">Mobile</th>
                  <th className="px-4 py-3">Monthly amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredFlats.map((flat) => (
                  <tr key={flat.id}>
                    <td className="px-4 py-3 font-medium">{flat.flatNumber}</td>
                    <td className="px-4 py-3">
                      {flat.residentName ?? (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {flat.residentMobile || (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {formatInr(flat.monthlyAmount)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge flat={flat} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/admin/flats/${flat.id}`}
                        className={buttonVariants({
                          variant: "outline",
                          size: "sm",
                        })}
                      >
                        Manage
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Add flat dialog — starts empty every time */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add flat</DialogTitle>
            <DialogDescription>
              Enter the flat number and monthly maintenance amount in INR.
            </DialogDescription>
          </DialogHeader>

          <form key={formKey} action={createFormAction} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="add-flat-number">Flat number</Label>
              <Input
                id="add-flat-number"
                name="flatNumber"
                type="text"
                defaultValue=""
                required
                disabled={isCreating}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="add-monthly-amount">Monthly amount (INR)</Label>
              <Input
                id="add-monthly-amount"
                name="monthlyAmount"
                type="text"
                inputMode="decimal"
                defaultValue=""
                required
                disabled={isCreating}
              />
            </div>

            {!createState.ok && createState.error ? (
              <p
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {createState.error}
              </p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddOpen(false)}
                disabled={isCreating}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isCreating}>
                {isCreating ? "Saving..." : "Add flat"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
