"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { CheckCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from "@/features/notifications/actions";
import type { NotificationItem } from "@/features/notifications/queries";

export function NotificationsClient({
  items,
}: {
  items: NotificationItem[];
}) {
  const [notice, setNotice] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const unreadCount = items.filter((n) => !n.readAt).length;

  function handleMarkOne(id: string) {
    startTransition(async () => {
      const res = await markNotificationReadAction(id);
      if (!res.ok && res.error) setNotice(res.error);
    });
  }

  function handleMarkAll() {
    startTransition(async () => {
      const res = await markAllNotificationsReadAction();
      setNotice(res.message ?? res.error ?? null);
    });
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Notifications
          </h1>
          <p className="text-sm text-muted-foreground">
            {unreadCount} unread notification{unreadCount === 1 ? "" : "s"}
          </p>
        </div>

        {unreadCount > 0 ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleMarkAll}
            disabled={isPending}
          >
            <CheckCheck className="mr-1.5 size-4" />
            Mark all as read
          </Button>
        ) : null}
      </div>

      {notice ? (
        <p
          role="status"
          className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground"
        >
          {notice}
        </p>
      ) : null}

      {items.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No notifications yet.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => (
            <Card
              key={item.id}
              className={item.readAt ? "opacity-80" : "border-primary/40"}
            >
              <CardContent className="flex flex-col gap-2 pt-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{item.title}</p>
                    {!item.readAt ? <Badge>Unread</Badge> : null}
                  </div>
                  <p className="text-sm text-muted-foreground">{item.body}</p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(item.createdAt).toLocaleString("en-IN", {
                      timeZone: "Asia/Kolkata",
                    })}
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap gap-1.5">
                  {item.link ? (
                    <Link
                      href={item.link}
                      className="inline-flex h-8 items-center rounded-md border border-input px-2.5 text-xs font-medium hover:bg-muted"
                    >
                      Open
                    </Link>
                  ) : null}
                  {!item.readAt ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isPending}
                      onClick={() => handleMarkOne(item.id)}
                    >
                      Mark read
                    </Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
