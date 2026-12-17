"use client";

import React, { useEffect, useState } from "react";
import { KeyRound, Eye, EyeOff, RefreshCw, Copy, Check, Loader2, AlertCircle } from "lucide-react";
import { parseApiError } from "@edge/api";
import { useUserService, AdminChangeUserPasswordResult } from "@/services/userService";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

export interface ChangePasswordTargetUser {
  id: string;
  name: string;
  email: string;
}

interface ChangeUserPasswordModalProps {
  open: boolean;
  targetUser: ChangePasswordTargetUser | null;
  onOpenChange: (open: boolean) => void;
  onSuccess?: (result: AdminChangeUserPasswordResult) => void;
}

function generateStrongPassword(length = 14): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%&*?";
  const all = upper + lower + digits + symbols;

  const pick = (charset: string): string => {
    if (typeof window !== "undefined" && window.crypto && window.crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      window.crypto.getRandomValues(buf);
      return charset[buf[0] % charset.length] ?? charset[0] ?? "A";
    }
    return charset[Math.floor(Math.random() * charset.length)] ?? charset[0] ?? "A";
  };

  const chars: string[] = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) {
    chars.push(pick(all));
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = chars[i];
    chars[i] = chars[j] ?? tmp;
    chars[j] = tmp;
  }

  return chars.join("");
}

function validatePassword(newPassword: string, confirmPassword: string): string | null {
  if (newPassword.length === 0) {
    return "New password is required.";
  }
  if (newPassword !== newPassword.trim()) {
    return "Password must not start or end with spaces.";
  }
  if (newPassword.length < 8) {
    return "Password must be at least 8 characters long.";
  }
  if (newPassword.length > 72) {
    return "Password must not exceed 72 characters.";
  }
  if (!/[A-Z]/.test(newPassword)) {
    return "Password must include at least one uppercase letter.";
  }
  if (!/[a-z]/.test(newPassword)) {
    return "Password must include at least one lowercase letter.";
  }
  if (!/[0-9]/.test(newPassword)) {
    return "Password must include at least one number.";
  }
  if (!/[^A-Za-z0-9]/.test(newPassword)) {
    return "Password must include at least one special character.";
  }
  if (confirmPassword !== newPassword) {
    return "Passwords do not match.";
  }
  return null;
}

export function ChangeUserPasswordModal({
  open,
  targetUser,
  onOpenChange,
  onSuccess,
}: ChangeUserPasswordModalProps) {
  const { changeUserPassword } = useUserService();

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [signOutOtherSessions, setSignOutOtherSessions] = useState(true);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setNewPassword("");
      setConfirmPassword("");
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      setSignOutOtherSessions(true);
      setCopied(false);
      setErrorMsg(null);
      setSubmitting(false);
    }
  }, [open]);

  const handleGenerate = () => {
    const generated = generateStrongPassword(14);
    setNewPassword(generated);
    setConfirmPassword(generated);
    setShowNewPassword(true);
    setCopied(false);
    setErrorMsg(null);
  };

  const handleCopy = async () => {
    if (newPassword.length === 0) return;
    try {
      await navigator.clipboard.writeText(newPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setErrorMsg("Unable to copy to clipboard. Copy the password manually before saving.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (targetUser === null) return;

    const validationError = validatePassword(newPassword, confirmPassword);
    if (validationError !== null) {
      setErrorMsg(validationError);
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const result = await changeUserPassword(targetUser.id, {
        newPassword,
        confirmPassword,
        signOutOtherSessions,
      });
      setNewPassword("");
      setConfirmPassword("");
      onOpenChange(false);
      if (onSuccess !== undefined) {
        onSuccess(result);
      }
    } catch (err: unknown) {
      setErrorMsg(parseApiError(err, "Failed to update password."));
    } finally {
      setSubmitting(false);
    }
  };

  const displayName =
    targetUser !== null && targetUser.name.trim().length > 0
      ? targetUser.name.trim()
      : targetUser?.email ?? "";

  return (
    <Dialog
      open={open && targetUser !== null}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !submitting) {
          onOpenChange(false);
        }
      }}
    >
      <DialogContent className="max-w-md w-[calc(100vw-1.5rem)] sm:w-[95vw] bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-white">
            <KeyRound className="w-4 h-4 text-indigo-500" />
            <span>Change Password</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-600 dark:text-slate-400 pt-1">
            Current password cannot be viewed. Set a new password for{" "}
            <strong className="text-slate-900 dark:text-white">{displayName}</strong>
            {targetUser !== null && targetUser.email !== displayName ? ` (${targetUser.email})` : ""}.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 pt-1">
          {errorMsg !== null && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="admin-new-password"
                className="text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                New Password
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleGenerate}
                  disabled={submitting}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-50"
                >
                  <RefreshCw className="w-3 h-3" /> Generate
                </button>
                {newPassword.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    disabled={submitting}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white ml-2 disabled:opacity-50"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-500" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" /> Copy
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
            <div className="relative">
              <input
                id="admin-new-password"
                type={showNewPassword ? "text" : "password"}
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (errorMsg !== null) setErrorMsg(null);
                }}
                autoComplete="new-password"
                placeholder="Min. 8 chars (A-Z, a-z, 0-9, symbol)"
                disabled={submitting}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 pr-10 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label={showNewPassword ? "Hide new password" : "Show new password"}
              >
                {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="admin-confirm-password"
              className="text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Confirm Password
            </label>
            <div className="relative">
              <input
                id="admin-confirm-password"
                type={showConfirmPassword ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (errorMsg !== null) setErrorMsg(null);
                }}
                autoComplete="new-password"
                placeholder="Re-enter new password"
                disabled={submitting}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 pr-10 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
              >
                {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={signOutOtherSessions}
              onChange={(e) => setSignOutOtherSessions(e.target.checked)}
              disabled={submitting}
              className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500"
            />
            <span>Sign out active sessions</span>
          </label>

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting || newPassword.length === 0 || confirmPassword.length === 0}
              className="bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : "Save Password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
