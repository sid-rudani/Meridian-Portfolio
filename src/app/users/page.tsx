"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, KeyRound, Plus, Shield, UserCheck, UserMinus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth-context";
import { TerminalShell } from "@/components/terminal-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { Select, Skeleton } from "@/components/ui/primitives";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTimeUi, formatMoneyUi, formatRoleLabel } from "@/lib/format-ui";

interface UserItem {
  id: string;
  username: string;
  email: string | null;
  fullName: string;
  isActive: boolean;
  mustResetPassword: boolean;
  notes: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  roles: string[];
  wallets: Array<{
    id: string;
    market: "INDIA" | "US";
    currency: "INR" | "USD";
    cashBalance: string;
  }>;
}

export default function UsersPage() {
  const { hasPermission } = useAuth();
  const canCreate = hasPermission("users:create");
  const canEdit = hasPermission("users:edit");
  const canAssignRole = hasPermission("roles:assign");
  const canDeactivate = hasPermission("users:deactivate");
  const canResetPw = hasPermission("users:reset_password");

  const [users, setUsers] = useState<UserItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Create user modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newFullName, setNewFullName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState("LOCAL_EDITOR");
  const [newNotes, setNewNotes] = useState("");
  const [submittingCreate, setSubmittingCreate] = useState(false);

  // Edit user modal
  const [editUser, setEditUser] = useState<UserItem | null>(null);
  const [editFullName, setEditFullName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRole, setEditRole] = useState("LOCAL_EDITOR");
  const [editNotes, setEditNotes] = useState("");
  const [resetPwValue, setResetPwValue] = useState("");
  const [submittingEdit, setSubmittingEdit] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/users", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to load users");
      setUsers(json.users ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load users");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingCreate(true);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: newUsername,
          fullName: newFullName,
          email: newEmail || undefined,
          password: newPassword,
          role: newRole,
          notes: newNotes || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to create user");
      toast.success(`Created user @${json.user.username} with independent INR & USD wallets`);
      setCreateOpen(false);
      setNewUsername("");
      setNewFullName("");
      setNewEmail("");
      setNewPassword("");
      setNewNotes("");
      await loadUsers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "User creation failed");
    } finally {
      setSubmittingCreate(false);
    }
  }

  function openEditModal(u: UserItem) {
    setEditUser(u);
    setEditFullName(u.fullName);
    setEditEmail(u.email ?? "");
    setEditRole(u.roles[0] ?? "LOCAL_EDITOR");
    setEditNotes(u.notes ?? "");
    setResetPwValue("");
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editUser) return;
    setSubmittingEdit(true);
    try {
      const payload: Record<string, unknown> = {};
      if (canEdit) {
        payload.fullName = editFullName;
        payload.email = editEmail || null;
        payload.notes = editNotes || null;
      }
      if (canAssignRole && editRole !== editUser.roles[0]) {
        payload.role = editRole;
      }
      if (canResetPw && resetPwValue.trim() !== "") {
        payload.newPassword = resetPwValue.trim();
      }

      const res = await fetch(`/api/users/${editUser.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Update failed");
      toast.success(`Updated @${editUser.username}`);
      setEditUser(null);
      await loadUsers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setSubmittingEdit(false);
    }
  }

  async function handleToggleActive(u: UserItem) {
    try {
      const res = await fetch(`/api/users/${u.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Status toggle failed");
      toast.success(`User @${u.username} ${!u.isActive ? "reactivated" : "deactivated"}`);
      await loadUsers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Status change failed");
    }
  }

  return (
    <TerminalShell
      title="User Management & RBAC"
      subtitle="Account lifecycle, role assignment, password resets, and individual wallet inspection"
      actions={
        canCreate ? (
          <Button type="button" size="sm" onClick={() => setCreateOpen(true)}>
            <UserPlus className="h-3.5 w-3.5" /> Create User
          </Button>
        ) : null
      }
    >
      {loading ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>User</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">INR Cash</TableHead>
                  <TableHead className="text-right">USD Cash</TableHead>
                  <TableHead>Last Login</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((u) => {
                  const inr = u.wallets.find((w) => w.currency === "INR")?.cashBalance ?? "0";
                  const usd = u.wallets.find((w) => w.currency === "USD")?.cashBalance ?? "0";
                  const isSuper = u.roles.includes("SUPER_ADMIN");
                  return (
                    <TableRow key={u.id}>
                      <TableCell>
                        <div className="font-medium">{u.fullName}</div>
                        <div className="font-mono text-[10px] text-muted-foreground">
                          @{u.username} {u.email ? `• ${u.email}` : ""}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {u.roles.map((r) => (
                            <Badge key={r} variant={isSuper ? "default" : "secondary"}>
                              {formatRoleLabel(r)}
                            </Badge>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={u.isActive ? "profit" : "destructive"}>
                          {u.isActive ? "Active" : "Inactive"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {formatMoneyUi(inr, "INR")}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {formatMoneyUi(usd, "USD")}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDateTimeUi(u.lastLoginAt)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button asChild variant="ghost" size="sm">
                            <Link href={`/users/${u.id}`}>
                              Portfolio <ArrowUpRight className="h-3.5 w-3.5" />
                            </Link>
                          </Button>
                          {(canEdit || canAssignRole || canResetPw) && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openEditModal(u)}
                            >
                              <Shield className="h-3.5 w-3.5" /> Manage
                            </Button>
                          )}
                          {canDeactivate && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleToggleActive(u)}
                              title={u.isActive ? "Deactivate User" : "Reactivate User"}
                            >
                              {u.isActive ? (
                                <UserMinus className="h-3.5 w-3.5 text-destructive" />
                              ) : (
                                <UserCheck className="h-3.5 w-3.5 text-profit" />
                              )}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Create User Modal */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Provision Internal User Account</DialogTitle>
            <DialogDescription>
              Creates the user with independent Indian (INR) and US (USD) wallets. User will be
              prompted to rotate the initial password on first use.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateUser} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="nu-username">Username</Label>
                <Input
                  id="nu-username"
                  placeholder="e.g. karan_sharma"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="nu-role">Role</Label>
                <Select value={newRole} onChange={(e) => setNewRole(e.target.value)}>
                  <option value="LOCAL_EDITOR">Local Editor</option>
                  <option value="GLOBAL_EDITOR">Global Editor</option>
                  <option value="VIEWER">Viewer</option>
                  <option value="SUPER_ADMIN">Super Admin</option>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nu-fullname">Full Name</Label>
              <Input
                id="nu-fullname"
                placeholder="Full display name"
                value={newFullName}
                onChange={(e) => setNewFullName(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="nu-email">Email (Optional)</Label>
                <Input
                  id="nu-email"
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="nu-pw">Initial Password (min 8 chars)</Label>
                <Input
                  id="nu-pw"
                  type="password"
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nu-notes">Notes</Label>
              <Input
                id="nu-notes"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submittingCreate}>
                <Plus className="h-3.5 w-3.5" />
                {submittingCreate ? "Creating..." : "Create Account"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit / Role / Reset Password Modal */}
      <Dialog open={Boolean(editUser)} onOpenChange={(o) => !o && setEditUser(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Manage User — @{editUser?.username}</DialogTitle>
            <DialogDescription>
              Update profile metadata, assign RBAC role, or issue an audited password reset.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="eu-name">Full Name</Label>
              <Input
                id="eu-name"
                value={editFullName}
                onChange={(e) => setEditFullName(e.target.value)}
                disabled={!canEdit}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="eu-email">Email</Label>
                <Input
                  id="eu-email"
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  disabled={!canEdit}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="eu-role">RBAC Role</Label>
                <Select
                  id="eu-role"
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value)}
                  disabled={!canAssignRole}
                >
                  <option value="LOCAL_EDITOR">Local Editor</option>
                  <option value="GLOBAL_EDITOR">Global Editor</option>
                  <option value="VIEWER">Viewer</option>
                  <option value="SUPER_ADMIN">Super Admin</option>
                </Select>
              </div>
            </div>
            {canResetPw && (
              <div className="space-y-1.5 rounded-md border border-border bg-muted/30 p-3">
                <Label htmlFor="eu-pw" className="flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-amber-500" />
                  Reset Password (leave blank to keep unchanged)
                </Label>
                <Input
                  id="eu-pw"
                  type="password"
                  minLength={8}
                  placeholder="New temporary password (min 8 chars)"
                  value={resetPwValue}
                  onChange={(e) => setResetPwValue(e.target.value)}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="eu-notes">Notes</Label>
              <Input
                id="eu-notes"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                disabled={!canEdit}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditUser(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submittingEdit}>
                {submittingEdit ? "Saving..." : "Save Changes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </TerminalShell>
  );
}
