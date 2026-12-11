"use client";

import React from "react";
import { useClerk, useAuth, useUser } from "@clerk/nextjs";
import { usePublicSystemConfig } from "@edge/api";
import { ShieldAlert, LogOut, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { useAdminScope } from "@/lib/admin-scope-context";

function isLocalhostAddress(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0";
  } catch {
    return false;
  }
}

interface AdminAuthGuardProps {
  children: React.ReactNode;
}

export function AdminAuthGuard({ children }: AdminAuthGuardProps) {
  const { signOut } = useClerk();
  const { isLoaded: isAuthLoaded, isSignedIn } = useAuth();
  const { user } = useUser();
  const { currentUser, isLoadingUser, isSuperAdmin, userProfileError, retryUserProfile } = useAdminScope();
  const { config: publicConfig } = usePublicSystemConfig({ revalidateOnFocus: false });

  const envInternalUrl = (process.env.NEXT_PUBLIC_INTERNAL_APP_URL ?? "").trim();
  const configuredInternalUrl = (publicConfig.internalPortalBaseUrl ?? "").trim();
  const currentOrigin =
    typeof window !== "undefined" && typeof window.location?.origin === "string"
      ? window.location.origin
      : "";
  const currentIsNonLocal = currentOrigin.length > 0 && !isLocalhostAddress(currentOrigin);

  const internalAppUrl =
    envInternalUrl.length > 0
      ? envInternalUrl
      : configuredInternalUrl.length > 0 && (!isLocalhostAddress(configuredInternalUrl) || !currentIsNonLocal)
        ? configuredInternalUrl
        : "/";

  // 1. Loading State (only before initial verification; never unmount an already-verified workspace)
  if (!isAuthLoaded || (isSignedIn && currentUser === null && (isLoadingUser || userProfileError === undefined))) {
    return (
      <div className="flex h-screen w-full flex-col items-center justify-center bg-background px-4">
        <div className="flex flex-col items-center space-y-4 text-center">
          <div className="relative">
            <div className="absolute inset-0 rounded-full bg-blue-500/20 blur-xl animate-pulse" />
            <div className="relative rounded-2xl bg-card border border-border p-4 shadow-xl">
              <Loader2 className="h-8 w-8 animate-spin text-blue-600 dark:text-blue-400" />
            </div>
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-foreground">Verifying Privileges</h2>
            <p className="text-sm text-muted-foreground">Checking Super Administrator access permissions...</p>
          </div>
        </div>
      </div>
    );
  }

  // 2. Unauthenticated State (handled by Clerk middleware / redirects)
  if (!isSignedIn) {
    return null;
  }

  // 2b. Transient error while loading profile on initial boot -> offer retry instead of misreporting Access Denied
  if (currentUser === null && userProfileError !== undefined) {
    return (
      <div className="flex min-h-screen w-full flex-col items-center justify-center bg-background px-4 py-8">
        <div className="w-full max-w-md space-y-5 rounded-2xl border border-amber-500/30 bg-card p-6 shadow-2xl sm:p-8 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400">
            <RefreshCw className="h-7 w-7" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold tracking-tight text-foreground">
              Unable to Verify Admin Session
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              The administration service did not respond while verifying your privileges. Your sign-in session is still active.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={retryUserProfile}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90 transition-colors cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              Retry Verification
            </button>
            <button
              type="button"
              onClick={() => {
                void signOut({ redirectUrl: "/sign-in" });
              }}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-medium text-foreground shadow-sm hover:bg-muted transition-colors cursor-pointer"
            >
              <LogOut className="h-4 w-4 text-muted-foreground" />
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. Authenticated and definitively confirmed NOT a SuperAdmin -> Access Denied
  if (currentUser !== null && !isSuperAdmin) {
    const displayName =
      currentUser !== null && (currentUser.firstName.length > 0 || currentUser.lastName.length > 0)
        ? `${currentUser.firstName} ${currentUser.lastName}`.trim()
        : user?.fullName !== null && user?.fullName !== undefined && user.fullName.length > 0
        ? user.fullName
        : "Authenticated User";

    const displayEmail =
      currentUser?.email !== null && currentUser?.email !== undefined && currentUser.email.length > 0
        ? currentUser.email
        : user?.primaryEmailAddress?.emailAddress !== null && user?.primaryEmailAddress?.emailAddress !== undefined
        ? user.primaryEmailAddress.emailAddress
        : "No email associated";

    return (
      <div className="flex min-h-screen w-full flex-col items-center justify-center bg-background px-4 py-8">
        <div className="w-full max-w-lg space-y-6 rounded-2xl border border-destructive/20 bg-card p-6 shadow-2xl sm:p-8 text-center">
          {/* Glowing Warning Icon */}
          <div className="mx-auto relative flex h-20 w-20 items-center justify-center">
            <div className="absolute inset-0 rounded-full bg-destructive/15 blur-xl" />
            <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-destructive/10 border border-destructive/30 text-destructive">
              <ShieldAlert className="h-8 w-8" />
            </div>
          </div>

          {/* Heading and Description */}
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-destructive">
              Access Restricted
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Super Administrator Required
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Access to the <span className="font-semibold text-foreground">NTC-EDGE System Administration</span> portal is strictly limited to authorized Super Administrators.
            </p>
          </div>

          {/* User Profile Card */}
          <div className="rounded-xl border border-border bg-muted/40 p-4 text-left space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Signed in account
            </div>
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium text-foreground text-sm">{displayName}</p>
                <p className="text-xs text-muted-foreground font-mono">{displayEmail}</p>
              </div>
              <span className="inline-flex items-center rounded-md bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400 border border-amber-500/20">
                Non-SuperAdmin
              </span>
            </div>
          </div>

          {/* Information & Guidance */}
          <p className="text-xs text-muted-foreground leading-relaxed">
            Regional Directors, Licensing Evaluators, Enforcement Staff, and Administrative Officers should sign in through the <strong>Internal Staff Workstation</strong>.
          </p>

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <a
              href={internalAppUrl}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90 transition-colors"
            >
              <ExternalLink className="h-4 w-4" />
              Internal Workstation
            </a>
            <button
              type="button"
              onClick={() => {
                void signOut({ redirectUrl: "/sign-in" });
              }}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-medium text-foreground shadow-sm hover:bg-muted transition-colors cursor-pointer"
            >
              <LogOut className="h-4 w-4 text-muted-foreground" />
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 4. Authorized SuperAdmin
  return <>{children}</>;
}
