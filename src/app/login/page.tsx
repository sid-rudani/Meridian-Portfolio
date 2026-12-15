"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Landmark, Lock, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";

const DEMO_USERS = [
  { label: "Super Admin", username: "superadmin", password: "Password@123" },
  { label: "Global Editor", username: "globaleditor", password: "Password@123" },
  { label: "Local Editor (Rohan)", username: "local_rohan", password: "Password@123" },
  { label: "Viewer", username: "viewer", password: "Password@123" },
];

export default function LoginPage() {
  const router = useRouter();
  const { setAuthenticatedUser, refreshUser } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message ?? "Authentication failed");
      }

      setAuthenticatedUser(data.user);
      const verified = await refreshUser();
      if (!verified) {
        throw new Error(
          "Session cookie could not be verified. Check browser cookie settings and try again."
        );
      }

      toast.success(`Signed in as ${data.user.fullName}`);

      const perms: string[] = verified.permissions ?? [];
      const target =
        verified.roles?.includes("SUPER_ADMIN") || perms.includes("portfolio:view_all")
          ? "/dashboard"
          : "/portfolio";
      router.replace(target);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Invalid credentials";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md space-y-4">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow">
            <Landmark className="h-5 w-5" />
          </div>
          <h1 className="text-lg font-bold tracking-tight">Meridian Pool Terminal</h1>
          <p className="text-xs text-muted-foreground">
            Internal Multi-User Investment Pool &amp; Portfolio Management
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-primary" />
              Terminal Sign In
            </CardTitle>
            <CardDescription>
              Private internal platform. Public registration is disabled; accounts are provisioned by Super Admin.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-3.5">
              {errorMsg && (
                <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="username">Username</Label>
                <Input
                  id="username"
                  autoComplete="username"
                  placeholder="Enter assigned username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">Password</Label>
                  <Link
                    href="/reset-password"
                    className="text-[11px] text-primary hover:underline"
                  >
                    Forgot / Reset Password?
                  </Link>
                </div>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Enter password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>

              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? "Authenticating..." : "Sign In to Terminal"}
              </Button>
            </form>
          </CardContent>
        </Card>

        {process.env.NODE_ENV !== "production" && (
          <Card className="border-dashed">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs">Development Demo Accounts</CardTitle>
              <CardDescription className="text-[11px]">
                Click a role below to prefill seeded development credentials (`Password@123`).
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-1.5">
              {DEMO_USERS.map((d) => (
                <Button
                  key={d.username}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="justify-start text-[11px]"
                  onClick={() => {
                    setUsername(d.username);
                    setPassword(d.password);
                  }}
                >
                  {d.label}
                </Button>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
