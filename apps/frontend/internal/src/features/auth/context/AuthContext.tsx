import { createContext, useContext, ReactNode, useState, useEffect, useCallback, useRef } from "react";
import { Modal, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import * as SecureStore from "expo-secure-store";
import { useAuth, useClerk, useUser, useSignIn, useSignUp } from "@clerk/expo";
import { Icon, TYPOGRAPHY } from "@edge/ui";
import {
  parseApiError,
  parseAuthError,
  verifyStaffMembership,
  fetchMyTenantMemberships,
  usePublicSystemConfig,
  setTokenProvider,
  setTenantId,
  clearTokenState,
  clearApiCache,
  realTimeService,
  subscribeUnauthorized,
  refreshAuthToken,
  TokenProviderOptions,
  getSharedLastActivityTs,
  recordSharedActivity,
  subscribeSharedActivity,
  generateSafeUsername,
  isClerkUnknownParamError,
  isWebSsoCallbackSearch,
  storeOneTimeSsoError,
  stripSsoCallbackParams,
  toSameOriginRelativePath,
} from "@edge/api";
import { RegionSelectionModal } from "../../login/components/RegionSelectionModal";
import {
  MfaOtpVerificationModal,
  MfaStrategy,
  SupportedFactor,
} from "../../login/components/MfaOtpVerificationModal";

const SELECTED_REGION_STORAGE_KEY = "ntc_edge_selected_region_code";
const ACTIVE_ROLE_STORAGE_KEY = "edge_internal_active_role";

function clearStoredActiveRole(): void {
  try {
    if (Platform.OS === "web" && typeof window !== "undefined" && window.localStorage) {
      window.localStorage.removeItem(ACTIVE_ROLE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage delete errors
  }
}

async function getStoredRegionCode(): Promise<string | null> {
  try {
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.localStorage) {
        return window.localStorage.getItem(SELECTED_REGION_STORAGE_KEY);
      }
      return null;
    }
    return await SecureStore.getItemAsync(SELECTED_REGION_STORAGE_KEY);
  } catch {
    return null;
  }
}

async function setStoredRegionCode(code: string): Promise<void> {
  try {
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.setItem(SELECTED_REGION_STORAGE_KEY, code);
      }
      return;
    }
    await SecureStore.setItemAsync(SELECTED_REGION_STORAGE_KEY, code);
  } catch {
    // Ignore storage write errors
  }
}

async function removeStoredRegionCode(): Promise<void> {
  try {
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.removeItem(SELECTED_REGION_STORAGE_KEY);
      }
      return;
    }
    await SecureStore.deleteItemAsync(SELECTED_REGION_STORAGE_KEY);
  } catch {
    // Ignore storage delete errors
  }
}

export interface UserProfile {
  id?: string;
  name: string;
  dbFullName?: string;
  email: string;
  username?: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  suffix?: string;
  avatarUrl?: string;
  region?: string;
  tenantId?: string;
  tenantName?: string;
  roles?: string[];
  roleKeys?: string[];
  permissions?: string[];
  isSuperAdmin?: boolean;
}

interface AuthContextType {
  isAuthenticated: boolean;
  user: UserProfile | null;
  loginWithClerk: (email: string, password: string) => Promise<void>;
  signUpWithClerk: (email: string, password: string) => Promise<boolean>;
  verifySignUp: (code: string) => Promise<void>;
  verifyMfaOtp: (strategy: MfaStrategy, code: string) => Promise<void>;
  resendMfaOtp: (strategy: MfaStrategy) => Promise<void>;
  mfaFactors: SupportedFactor[] | null;
  cancelMfaVerification: () => void;
  logout: () => Promise<void>;
  isLoading: boolean;
  clerkUser: ReturnType<typeof useUser>['user'];
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const CLERK_PUBLISHABLE_KEY = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "";

function extractSafeIdentifier(factor: unknown): string | undefined {
  if (typeof factor === "object" && factor !== null) {
    const val = Reflect.get(factor, "safeIdentifier");
    if (typeof val === "string") return val;
  }
  return undefined;
}

function extractStrategy(factor: unknown): MfaStrategy | undefined {
  if (typeof factor === "object" && factor !== null) {
    const val = Reflect.get(factor, "strategy");
    if (val === "email_code" || val === "phone_code" || val === "totp") {
      return val;
    }
  }
  return undefined;
}

function isHttpStatusError(err: unknown, targetStatus: number): boolean {
  if (typeof err !== "object" || err === null) return false;
  const response = Reflect.get(err, "response");
  if (typeof response !== "object" || response === null) return false;
  return Reflect.get(response, "status") === targetStatus;
}

function isSuperAdminClerkUser(cu: ReturnType<typeof useUser>["user"]): boolean {
  if (cu === null || cu === undefined) return false;
  const primaryEmail = (cu.primaryEmailAddress?.emailAddress ?? cu.emailAddresses[0]?.emailAddress ?? "").toLowerCase();
  if (primaryEmail === "superadmin@ntcedge.com") {
    return true;
  }
  const pubMeta = cu.publicMetadata;
  if (typeof pubMeta === "object" && pubMeta !== null) {
    if (pubMeta["is_super_admin"] === true || pubMeta["role"] === "superadmin") {
      return true;
    }
  }
  return false;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const isClerkEnabled = typeof CLERK_PUBLISHABLE_KEY === "string" && CLERK_PUBLISHABLE_KEY.trim().length > 0;
  const [selectedRegionState, setSelectedRegionState] = useState<string | undefined>(undefined);
  const [isMembershipVerified, setIsMembershipVerified] = useState<boolean>(false);
  const [isRestoringSession, setIsRestoringSession] = useState<boolean>(true);
  const [mfaFactors, setMfaFactors] = useState<SupportedFactor[] | null>(null);
  const [mfaStage, setMfaStage] = useState<"first_factor" | "second_factor" | null>(null);
  const [needsNewPassword, setNeedsNewPassword] = useState<boolean>(false);
  const [newPasswordValue, setNewPasswordValue] = useState<string>("");
  const [confirmNewPasswordValue, setConfirmNewPasswordValue] = useState<string>("");
  const [newPasswordError, setNewPasswordError] = useState<string | null>(null);
  const [isSubmittingNewPassword, setIsSubmittingNewPassword] = useState<boolean>(false);

  const [backendStaffClaims, setBackendStaffClaims] = useState<{
    userId?: string;
    tenantId?: string;
    tenantName?: string;
    roles?: string[];
    roleKeys?: string[];
    permissions?: string[];
    isSuperAdmin?: boolean;
    fullName?: string;
    firstName?: string;
    middleName?: string;
    lastName?: string;
    suffix?: string;
  }>({});

  // Clerk custom flow hooks (Clerk Expo SDK v3)
  const clerk = useClerk();
  const clerkAuth = useAuth();
  const clerkUser = useUser();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();

  // Complete same-tab Web SSO redirect callbacks cleanly inside the active window
  const ssoCallbackHandledRef = useRef(false);
  useEffect(() => {
    if (
      Platform.OS !== "web" ||
      typeof window === "undefined" ||
      !isClerkEnabled ||
      !clerkAuth.isLoaded ||
      ssoCallbackHandledRef.current
    ) {
      return;
    }

    if (!isWebSsoCallbackSearch(window.location.search)) {
      return;
    }

    ssoCallbackHandledRef.current = true;
    const handleCallbackFn =
      typeof clerk === "object" && clerk !== null
        ? Reflect.get(clerk, "handleRedirectCallback")
        : undefined;

    if (typeof handleCallbackFn !== "function") {
      const cleaned = stripSsoCallbackParams(window.location.pathname, window.location.search);
      window.history.replaceState(null, "", cleaned);
      return;
    }

    const sameTabNavigate = (to: string): Promise<void> => {
      const relative = toSameOriginRelativePath(to, window.location.origin);
      if (relative !== null) {
        window.history.replaceState(null, "", relative);
      }
      return Promise.resolve();
    };

    void Promise.resolve(
      Reflect.apply(handleCallbackFn, clerk, [
        {
          signInUrl: "/internal/login",
          signUpUrl: "/internal/login",
          signInFallbackRedirectUrl: "/dashboard",
          signUpFallbackRedirectUrl: "/internal/login",
        },
        sameTabNavigate,
      ])
    )
      .catch((err: unknown) => {
        const msg = parseAuthError(
          err,
          "Google sign-in could not be completed. Please verify your staff account and try again."
        );
        storeOneTimeSsoError("edge_internal_sso_error", msg);
      })
      .finally(() => {
        if (isWebSsoCallbackSearch(window.location.search)) {
          const cleaned = stripSsoCallbackParams(window.location.pathname, window.location.search);
          window.history.replaceState(null, "", cleaned);
        }
      });
  }, [isClerkEnabled, clerkAuth.isLoaded, clerk]);

  const getTokenRef = useRef(clerkAuth.getToken);
  getTokenRef.current = clerkAuth.getToken;

  const signOutRef = useRef(clerkAuth.signOut);
  signOutRef.current = clerkAuth.signOut;

  const isMembershipVerifiedRef = useRef(isMembershipVerified);
  isMembershipVerifiedRef.current = isMembershipVerified;

  const selectedRegionRef = useRef<string | undefined>(selectedRegionState);
  selectedRegionRef.current = selectedRegionState;

  const isLoggingOutRef = useRef(false);
  const isVerifyingUnauthorizedRef = useRef(false);
  const [idleWarningSecondsLeft, setIdleWarningSecondsLeft] = useState<number | null>(null);
  const idleWarningVisibleRef = useRef(false);
  idleWarningVisibleRef.current = idleWarningSecondsLeft !== null;
  const localLastActivityRef = useRef<number>(Date.now());

  // Register a stable ref-backed token provider so Clerk re-renders never leave activeTokenProvider null mid-request
  useEffect(() => {
    if (isClerkEnabled && clerkAuth.isSignedIn) {
      setTokenProvider((opts?: TokenProviderOptions) => {
        const provider = getTokenRef.current;
        if (provider === undefined) {
          return Promise.resolve(null);
        }
        return provider(opts);
      });
    } else if (!isClerkEnabled || clerkAuth.isLoaded) {
      setTokenProvider(null);
    }
  }, [isClerkEnabled, clerkAuth.isLoaded, clerkAuth.isSignedIn]);

  const logout = useCallback(async () => {
    if (isLoggingOutRef.current) return;
    isLoggingOutRef.current = true;
    setIdleWarningSecondsLeft(null);

    if (Platform.OS === "web" && typeof window !== "undefined" && window.history !== undefined) {
      window.history.replaceState(null, "", "/internal/login");
    }

    clearTokenState();
    await removeStoredRegionCode();
    clearStoredActiveRole();
    setIsMembershipVerified(false);
    setSelectedRegionState(undefined);
    setMfaFactors(null);
    setBackendStaffClaims({});

    try {
      await realTimeService.disconnectAll();
    } catch {
      // Ignore SignalR disconnect errors on sign-out
    }

    try {
      await clearApiCache();
    } catch {
      // Ignore SWR cache clear errors
    }

    try {
      if (isClerkEnabled && signOutRef.current !== undefined) {
        await signOutRef.current();
      }
    } catch (err: unknown) {
      console.error("[AuthContext] Clerk signOut error:", err);
    } finally {
      if (Platform.OS === "web" && typeof window !== "undefined" && window.history !== undefined) {
        window.history.replaceState(null, "", "/internal/login");
      }
      isLoggingOutRef.current = false;
    }
  }, [isClerkEnabled]);

  // Verify whether Clerk session / tenant membership is truly expired before evicting on 401
  useEffect(() => {
    return subscribeUnauthorized(() => {
      if (!isMembershipVerifiedRef.current || isLoggingOutRef.current || isVerifyingUnauthorizedRef.current) {
        return;
      }

      isVerifyingUnauthorizedRef.current = true;
      void (async () => {
        try {
          const freshToken = await refreshAuthToken();
          if (freshToken === null || freshToken.length === 0) {
            await logout();
            return;
          }

          const activeRegion = selectedRegionRef.current;
          if (activeRegion === undefined || activeRegion.trim().length === 0) {
            return;
          }

          const verifiedClaims = await verifyStaffMembership(freshToken, activeRegion);
          setTenantId(verifiedClaims.tenantId ?? null);
          setBackendStaffClaims({
            userId: verifiedClaims.userId,
            tenantId: verifiedClaims.tenantId,
            tenantName: verifiedClaims.tenantName,
            roles: verifiedClaims.assignedRoles,
            roleKeys: verifiedClaims.assignedRoleKeys,
            permissions: verifiedClaims.effectivePermissions,
            isSuperAdmin: verifiedClaims.isSuperAdmin === true,
            fullName: verifiedClaims.fullName ?? undefined,
            firstName: verifiedClaims.firstName ?? undefined,
            middleName: verifiedClaims.middleName ?? undefined,
            lastName: verifiedClaims.lastName ?? undefined,
            suffix: verifiedClaims.suffix ?? undefined,
          });
        } catch (err: unknown) {
          // Only evict on confirmed 401 authentication failure — never log out SuperAdmin/staff on 403 authorization responses (Row 30)
          if (isHttpStatusError(err, 401)) {
            await logout();
          }
          // Transient network/5xx or 403 responses must not evict an active staff session
        } finally {
          isVerifyingUnauthorizedRef.current = false;
        }
      })();
    });
  }, [logout]);

  // Public System Configuration (Security: SESSION_TIMEOUT_MINS, MAX_FAILED_LOGINS & Maintenance Lockout)
  const {
    config: publicConfig,
    isLoading: isCheckingConfig,
    refetch: refetchPublicConfig,
  } = usePublicSystemConfig({
    revalidateOnFocus: true,
    refreshInterval: 120000,
  });
  const [isRefreshingMaintenance, setIsRefreshingMaintenance] = useState(false);
  const failedLoginCountRef = useRef<number>(0);
  const lockoutUntilMsRef = useRef<number>(0);

  const handleStaySignedIn = useCallback(() => {
    const now = Date.now();
    localLastActivityRef.current = now;
    recordSharedActivity(now, { force: true });
    setIdleWarningSecondsLeft(null);
  }, []);

  // Enforce configured SESSION_TIMEOUT_MINS idle timeout with cross-tab activity sync & warning countdown
  useEffect(() => {
    if (
      Platform.OS !== "web" ||
      typeof window === "undefined" ||
      !isMembershipVerified ||
      publicConfig.sessionTimeoutMins <= 0
    ) {
      setIdleWarningSecondsLeft(null);
      return;
    }

    const timeoutMs = publicConfig.sessionTimeoutMins * 60 * 1000;
    const warningLeadMs = Math.min(2 * 60 * 1000, Math.max(15 * 1000, Math.floor(timeoutMs / 3)));

    const initialNow = Date.now();
    localLastActivityRef.current = initialNow;
    recordSharedActivity(initialNow, { force: true });

    const markActive = () => {
      if (idleWarningVisibleRef.current) {
        return;
      }
      const now = Date.now();
      localLastActivityRef.current = now;
      recordSharedActivity(now);
    };

    const windowEvents = ["mousemove", "keydown", "pointerdown", "touchstart", "input", "focus"];
    for (const evt of windowEvents) {
      window.addEventListener(evt, markActive, { passive: true });
    }
    if (typeof document !== "undefined") {
      document.addEventListener("scroll", markActive, { capture: true, passive: true });
    }

    const unsubscribeCrossTab = subscribeSharedActivity((sharedTs) => {
      if (sharedTs > localLastActivityRef.current) {
        localLastActivityRef.current = sharedTs;
      }
      if (idleWarningVisibleRef.current) {
        setIdleWarningSecondsLeft(null);
      }
    });

    const intervalId = setInterval(() => {
      if (!isMembershipVerifiedRef.current || isLoggingOutRef.current) {
        return;
      }

      const lastActivity = Math.max(localLastActivityRef.current, getSharedLastActivityTs());
      const elapsedMs = Date.now() - lastActivity;
      const remainingMs = timeoutMs - elapsedMs;

      if (remainingMs <= 0) {
        setIdleWarningSecondsLeft(null);
        void logout();
      } else if (remainingMs <= warningLeadMs) {
        setIdleWarningSecondsLeft(Math.max(1, Math.ceil(remainingMs / 1000)));
      } else if (idleWarningVisibleRef.current) {
        setIdleWarningSecondsLeft(null);
      }
    }, 1000);

    return () => {
      clearInterval(intervalId);
      unsubscribeCrossTab();
      for (const evt of windowEvents) {
        window.removeEventListener(evt, markActive);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("scroll", markActive, { capture: true });
      }
    };
  }, [isMembershipVerified, publicConfig.sessionTimeoutMins, logout]);

  // Restore stored region code on page reload and verify membership before mounting /dashboard
  useEffect(() => {
    let isMounted = true;

    async function restoreAndVerifyRegion() {
      if (!isClerkEnabled) {
        if (isMounted) setIsRestoringSession(false);
        return;
      }

      if (!clerkAuth.isLoaded || !clerkUser.isLoaded) {
        return;
      }

      if (!clerkAuth.isSignedIn) {
        clearTokenState();
        if (isMounted) {
          setIsMembershipVerified(false);
          setSelectedRegionState(undefined);
          setBackendStaffClaims({});
          setIsRestoringSession(false);
        }
        return;
      }

      if (isMembershipVerifiedRef.current) {
        if (isMounted) setIsRestoringSession(false);
        return;
      }

      if (isMounted) setIsRestoringSession(true);

      const storedRegion = await getStoredRegionCode();

      try {
        setTokenProvider((opts?: TokenProviderOptions) => {
          const provider = getTokenRef.current;
          if (provider === undefined) {
            return Promise.resolve(null);
          }
          return provider(opts);
        });
        let token = getTokenRef.current ? await getTokenRef.current() : null;
        if (token === null || token.length === 0) {
          token = await refreshAuthToken();
        }

        let targetRegionCode = storedRegion !== null && storedRegion.trim().length > 0 ? storedRegion.trim() : null;

        // If no stored region exists yet (e.g. fresh login), check if the user is a single-tenant non-SuperAdmin staff member
        if (targetRegionCode === null) {
          const isSuperAdmin = isSuperAdminClerkUser(clerkUser.user);
          if (!isSuperAdmin) {
            const memberships = await fetchMyTenantMemberships(token);
            const activeMemberships = memberships.filter((m) => m.isActive !== false);
            if (activeMemberships.length === 1) {
              targetRegionCode = activeMemberships[0].regionCode;
            }
          }
        }

        if (targetRegionCode === null) {
          if (isMounted) setIsRestoringSession(false);
          return;
        }

        let verifiedClaims;
        try {
          verifiedClaims = await verifyStaffMembership(token, targetRegionCode);
        } catch (verifyErr: unknown) {
          if (isHttpStatusError(verifyErr, 401)) {
            const freshToken = await refreshAuthToken();
            if (freshToken !== null && freshToken.length > 0) {
              verifiedClaims = await verifyStaffMembership(freshToken, targetRegionCode);
            } else {
              throw verifyErr;
            }
          } else {
            throw verifyErr;
          }
        }

        const confirmedRegionCode = verifiedClaims.regionCode || targetRegionCode;
        if (isMounted) {
          setTenantId(verifiedClaims.tenantId ?? null);
          setBackendStaffClaims({
            userId: verifiedClaims.userId,
            tenantId: verifiedClaims.tenantId,
            tenantName: verifiedClaims.tenantName,
            roles: verifiedClaims.assignedRoles,
            roleKeys: verifiedClaims.assignedRoleKeys,
            permissions: verifiedClaims.effectivePermissions,
            isSuperAdmin: verifiedClaims.isSuperAdmin === true,
            fullName: verifiedClaims.fullName ?? undefined,
            firstName: verifiedClaims.firstName ?? undefined,
            middleName: verifiedClaims.middleName ?? undefined,
            lastName: verifiedClaims.lastName ?? undefined,
            suffix: verifiedClaims.suffix ?? undefined,
          });
          await setStoredRegionCode(confirmedRegionCode);
          setSelectedRegionState(confirmedRegionCode);
          setIsMembershipVerified(true);
          setIsRestoringSession(false);
        }
      } catch (err: unknown) {
        if (isMounted) {
          const isUnauthorized = isHttpStatusError(err, 401);
          const isForbidden = isHttpStatusError(err, 403);

          setTenantId(null);
          setIsMembershipVerified(false);
          setBackendStaffClaims({});

          if (isUnauthorized || isForbidden) {
            await removeStoredRegionCode();
            clearStoredActiveRole();
            setSelectedRegionState(undefined);
          }

          if (isUnauthorized) {
            if (Platform.OS === "web") {
              storeOneTimeSsoError(
                "edge_internal_sso_error",
                "Your session could not be verified for the Internal portal. Please sign in with an authorized staff account."
              );
            }
            // Do NOT auto-call global Clerk signOut() here so sessions open in Admin/Client portals
            // in the same browser are not unexpectedly terminated (Row 82).
          }

          setIsRestoringSession(false);
        }
      }
    }

    void restoreAndVerifyRegion();

    return () => {
      isMounted = false;
    };
  }, [isClerkEnabled, clerkAuth.isLoaded, clerkAuth.isSignedIn, clerkUser.isLoaded, clerkUser.user]);

  const loginWithClerk = async (email: string, password: string) => {
    if (!isClerkEnabled) {
      console.error("[AuthContext] Auth configuration missing during login.");
      throw new Error("Sign-in is temporarily unavailable. Please try again later.");
    }

    if (publicConfig.internalMaintenanceMode) {
      throw new Error(
        `${publicConfig.systemName} Internal Officer Portal is currently under scheduled maintenance. Officer account sign-in and portal interactions are temporarily disabled.`
      );
    }

    if (signIn === null || signIn === undefined) {
      throw new Error("Authentication service is not loaded yet. Please try again.");
    }

    if (lockoutUntilMsRef.current > Date.now()) {
      const remainingMins = Math.max(1, Math.ceil((lockoutUntilMsRef.current - Date.now()) / 60000));
      throw new Error(
        `Maximum failed sign-in attempts (${publicConfig.maxFailedLogins}) reached. Please wait ${remainingMins} minute(s) before trying again.`
      );
    }

    await removeStoredRegionCode();
    setIsMembershipVerified(false);
    setSelectedRegionState(undefined);
    setMfaFactors(null);
    setMfaStage(null);

    const dispatchOtpCode = async (
      stage: "first_factor" | "second_factor",
      strategy: MfaStrategy
    ): Promise<void> => {
      if (strategy === "totp") {
        return;
      }
      if (stage === "second_factor") {
        if (strategy === "email_code") {
          const sendRes = await signIn.mfa.sendEmailCode();
          if (sendRes.error !== null && sendRes.error !== undefined) {
            throw sendRes.error;
          }
        } else if (strategy === "phone_code") {
          const sendRes = await signIn.mfa.sendPhoneCode();
          if (sendRes.error !== null && sendRes.error !== undefined) {
            throw sendRes.error;
          }
        }
        return;
      }

      if (strategy === "email_code") {
        const sendRes = await signIn.emailCode.sendCode();
        if (sendRes.error !== null && sendRes.error !== undefined) {
          throw sendRes.error;
        }
      } else if (strategy === "phone_code") {
        const sendRes = await signIn.phoneCode.sendCode();
        if (sendRes.error !== null && sendRes.error !== undefined) {
          throw sendRes.error;
        }
      }
    };

    const prepareChallengeFromCurrentSignIn = async (fallbackEmail: string): Promise<boolean> => {
      const status = signIn.status;
      if (
        status !== "needs_second_factor" &&
        status !== "needs_client_trust" &&
        status !== "needs_first_factor"
      ) {
        return false;
      }

      const stage: "first_factor" | "second_factor" =
        status === "needs_second_factor" || status === "needs_client_trust"
          ? "second_factor"
          : "first_factor";

      const rawFactors =
        stage === "second_factor"
          ? (Array.isArray(signIn.supportedSecondFactors) ? signIn.supportedSecondFactors : [])
          : (Array.isArray(signIn.supportedFirstFactors) ? signIn.supportedFirstFactors : []);

      const seenStrategies = new Set<MfaStrategy>();
      const factors: SupportedFactor[] = [];
      for (const f of rawFactors) {
        const strat = extractStrategy(f);
        if (strat !== undefined && !seenStrategies.has(strat)) {
          seenStrategies.add(strat);
          factors.push({
            strategy: strat,
            safeIdentifier: extractSafeIdentifier(f),
          });
        }
      }

      // Safe fallback when Clerk requests Client Trust / second-factor / first-factor verification
      // but the SDK resource has not populated supportedSecondFactors / supportedFirstFactors yet.
      if (factors.length === 0) {
        const safeEmailHint = fallbackEmail.includes("@") ? fallbackEmail.trim() : undefined;
        factors.push({
          strategy: "email_code",
          safeIdentifier: safeEmailHint,
        });
      }

      const priorityOrder: Record<MfaStrategy, number> = {
        email_code: 0,
        phone_code: 1,
        totp: 2,
      };
      factors.sort((a, b) => priorityOrder[a.strategy] - priorityOrder[b.strategy]);

      const initialFactor = factors[0];
      await dispatchOtpCode(stage, initialFactor.strategy);

      setMfaStage(stage);
      setMfaFactors(factors);
      return true;
    };

    // Step 1: Regular Clerk Credentials Authentication (supports both Email and Username)
    let passwordAccepted = false;
    try {
      const trimmedIdentifier = email.trim();
      try {
        const res = await signIn.password({
          identifier: trimmedIdentifier,
          password,
        });

        if (res.error !== null && res.error !== undefined) {
          throw res.error;
        }
        passwordAccepted = true;
      } catch (pwErr: unknown) {
        const errMsg = pwErr instanceof Error ? pwErr.message : String(pwErr);
        const errCode = typeof pwErr === "object" && pwErr !== null ? Reflect.get(pwErr, "code") : undefined;
        const rawErrors = typeof pwErr === "object" && pwErr !== null ? Reflect.get(pwErr, "errors") : undefined;
        const hasStrategyInvalidEntry =
          Array.isArray(rawErrors) &&
          rawErrors.some(
            (entry: unknown) =>
              typeof entry === "object" &&
              entry !== null &&
              Reflect.get(entry, "code") === "strategy_for_user_invalid"
          );
        const isStrategyInvalid =
          errMsg.includes("strategy_for_user_invalid") ||
          errMsg.includes("verification strategy is not valid") ||
          errCode === "strategy_for_user_invalid" ||
          hasStrategyInvalidEntry;

        const createFn = typeof signIn === "object" && signIn !== null ? Reflect.get(signIn, "create") : undefined;
        if (isStrategyInvalid && typeof createFn === "function") {
          const createRes: unknown = await Reflect.apply(createFn, signIn, [{ identifier: trimmedIdentifier }]);
          if (typeof createRes === "object" && createRes !== null) {
            const createErr = Reflect.get(createRes, "error");
            if (createErr !== null && createErr !== undefined) {
              throw createErr;
            }
          }
          passwordAccepted = true;
        } else {
          throw pwErr;
        }
      }

      if (signIn.status === "complete") {
        failedLoginCountRef.current = 0;
        lockoutUntilMsRef.current = 0;
        const finRes = await signIn.finalize();
        if (finRes.error !== null && finRes.error !== undefined) {
          throw finRes.error;
        }
      } else if (signIn.status === "needs_new_password") {
        failedLoginCountRef.current = 0;
        lockoutUntilMsRef.current = 0;
        setNewPasswordError(null);
        setNeedsNewPassword(true);
      } else if (await prepareChallengeFromCurrentSignIn(trimmedIdentifier)) {
        // OTP challenge dispatched cleanly and modal opened
      } else {
        console.error("[AuthContext] Incomplete sign-in status:", signIn.status);
        throw new Error("Sign-in could not be completed. Please try again.");
      }
    } catch (err: unknown) {
      setIsMembershipVerified(false);
      setMfaFactors(null);
      setMfaStage(null);
      if (!passwordAccepted) {
        failedLoginCountRef.current += 1;
        if (
          publicConfig.maxFailedLogins > 0 &&
          failedLoginCountRef.current >= publicConfig.maxFailedLogins
        ) {
          lockoutUntilMsRef.current = Date.now() + 5 * 60 * 1000;
          failedLoginCountRef.current = 0;
          throw new Error(
            `Maximum failed sign-in attempts (${publicConfig.maxFailedLogins}) reached. Account temporarily locked for 5 minutes.`
          );
        }
      }
      const parsedMessage = parseAuthError(err, "Invalid email or password. Please try again.");
      throw new Error(parsedMessage);
    }
  };

  const verifyMfaOtp = async (strategy: MfaStrategy, code: string) => {
    if (signIn === null || signIn === undefined) {
      throw new Error("Authentication service is not loaded yet.");
    }

    const effectiveStage: "first_factor" | "second_factor" =
      mfaStage ??
      (signIn.status === "needs_second_factor" || signIn.status === "needs_client_trust"
        ? "second_factor"
        : "first_factor");

    try {
      if (effectiveStage === "second_factor") {
        if (strategy === "email_code") {
          const res = await signIn.mfa.verifyEmailCode({ code });
          if (res.error !== null && res.error !== undefined) throw res.error;
        } else if (strategy === "phone_code") {
          const res = await signIn.mfa.verifyPhoneCode({ code });
          if (res.error !== null && res.error !== undefined) throw res.error;
        } else if (strategy === "totp") {
          const res = await signIn.mfa.verifyTOTP({ code });
          if (res.error !== null && res.error !== undefined) throw res.error;
        }
      } else {
        if (strategy === "email_code") {
          const res = await signIn.emailCode.verifyCode({ code });
          if (res.error !== null && res.error !== undefined) throw res.error;
        } else if (strategy === "phone_code") {
          const res = await signIn.phoneCode.verifyCode({ code });
          if (res.error !== null && res.error !== undefined) throw res.error;
        }
      }

      if (signIn.status === "complete") {
        failedLoginCountRef.current = 0;
        lockoutUntilMsRef.current = 0;
        const finRes = await signIn.finalize();
        if (finRes.error !== null && finRes.error !== undefined) throw finRes.error;
        setMfaFactors(null);
        setMfaStage(null);
      } else if (signIn.status === "needs_new_password") {
        failedLoginCountRef.current = 0;
        lockoutUntilMsRef.current = 0;
        setMfaFactors(null);
        setMfaStage(null);
        setNewPasswordError(null);
        setNeedsNewPassword(true);
      } else if (
        signIn.status === "needs_second_factor" ||
        signIn.status === "needs_client_trust"
      ) {
        // First factor passed and Clerk now requires a second factor / Client Trust OTP
        const secondFactorsRaw = Array.isArray(signIn.supportedSecondFactors)
          ? signIn.supportedSecondFactors
          : [];
        const seenNext = new Set<MfaStrategy>();
        const nextFactors: SupportedFactor[] = [];
        for (const f of secondFactorsRaw) {
          const strat = extractStrategy(f);
          if (strat !== undefined && !seenNext.has(strat)) {
            seenNext.add(strat);
            nextFactors.push({
              strategy: strat,
              safeIdentifier: extractSafeIdentifier(f),
            });
          }
        }
        if (nextFactors.length === 0) {
          nextFactors.push({
            strategy: "email_code",
            safeIdentifier:
              typeof signIn.identifier === "string" && signIn.identifier.includes("@")
                ? signIn.identifier
                : undefined,
          });
        }
        const priorityOrder: Record<MfaStrategy, number> = {
          email_code: 0,
          phone_code: 1,
          totp: 2,
        };
        nextFactors.sort((a, b) => priorityOrder[a.strategy] - priorityOrder[b.strategy]);

        if (nextFactors[0].strategy === "email_code") {
          const sendRes = await signIn.mfa.sendEmailCode();
          if (sendRes.error !== null && sendRes.error !== undefined) throw sendRes.error;
        } else if (nextFactors[0].strategy === "phone_code") {
          const sendRes = await signIn.mfa.sendPhoneCode();
          if (sendRes.error !== null && sendRes.error !== undefined) throw sendRes.error;
        }
        setMfaStage("second_factor");
        setMfaFactors(nextFactors);
      } else {
        console.error("[AuthContext] Incomplete MFA verification status:", signIn.status);
        throw new Error("Verification could not be completed. Please try again.");
      }
    } catch (err: unknown) {
      const parsedMessage = parseAuthError(
        err,
        "Invalid verification code. Please check and try again."
      );
      throw new Error(parsedMessage);
    }
  };

  const resendMfaOtp = async (strategy: MfaStrategy) => {
    if (signIn === null || signIn === undefined) {
      throw new Error("Authentication service is not loaded yet.");
    }

    const effectiveStage: "first_factor" | "second_factor" =
      mfaStage ??
      (signIn.status === "needs_second_factor" || signIn.status === "needs_client_trust"
        ? "second_factor"
        : "first_factor");

    try {
      if (effectiveStage === "second_factor") {
        if (strategy === "email_code") {
          const res = await signIn.mfa.sendEmailCode();
          if (res.error !== null && res.error !== undefined) throw res.error;
        } else if (strategy === "phone_code") {
          const res = await signIn.mfa.sendPhoneCode();
          if (res.error !== null && res.error !== undefined) throw res.error;
        }
      } else {
        if (strategy === "email_code") {
          const res = await signIn.emailCode.sendCode();
          if (res.error !== null && res.error !== undefined) throw res.error;
        } else if (strategy === "phone_code") {
          const res = await signIn.phoneCode.sendCode();
          if (res.error !== null && res.error !== undefined) throw res.error;
        }
      }
    } catch (err: unknown) {
      const parsedMessage = parseAuthError(
        err,
        "Unable to resend verification code. Please try again."
      );
      throw new Error(parsedMessage);
    }
  };

  const cancelMfaVerification = () => {
    setMfaFactors(null);
    setMfaStage(null);
    setNeedsNewPassword(false);
    setNewPasswordError(null);
    if (signIn !== null && signIn !== undefined) {
      void signIn.reset();
    }
  };

  const handleSubmitNewPassword = async () => {
    if (signIn === null || signIn === undefined) {
      setNewPasswordError("Authentication service is not loaded yet.");
      return;
    }
    if (newPasswordValue.length < 8) {
      setNewPasswordError("Password must be at least 8 characters long.");
      return;
    }
    if (newPasswordValue !== confirmNewPasswordValue) {
      setNewPasswordError("Passwords do not match.");
      return;
    }

    setNewPasswordError(null);
    setIsSubmittingNewPassword(true);
    try {
      const submitRes = await signIn.resetPasswordEmailCode.submitPassword({
        password: newPasswordValue,
      });
      if (submitRes.error !== null && submitRes.error !== undefined) {
        throw submitRes.error;
      }

      if (signIn.status === "complete") {
        const finRes = await signIn.finalize();
        if (finRes.error !== null && finRes.error !== undefined) {
          throw finRes.error;
        }
        setNeedsNewPassword(false);
        setNewPasswordValue("");
        setConfirmNewPasswordValue("");
      } else if (
        signIn.status === "needs_second_factor" ||
        signIn.status === "needs_client_trust"
      ) {
        setNeedsNewPassword(false);
        setNewPasswordValue("");
        setConfirmNewPasswordValue("");
        const sendRes = await signIn.mfa.sendEmailCode();
        if (sendRes.error !== null && sendRes.error !== undefined) {
          throw sendRes.error;
        }
        setMfaStage("second_factor");
        setMfaFactors([
          {
            strategy: "email_code",
            safeIdentifier:
              typeof signIn.identifier === "string" && signIn.identifier.includes("@")
                ? signIn.identifier
                : undefined,
          },
        ]);
      } else {
        setNewPasswordError("Password updated, but sign-in requires another step. Please sign in again.");
      }
    } catch (err: unknown) {
      setNewPasswordError(parseAuthError(err, "Unable to update password. Please try again."));
    } finally {
      setIsSubmittingNewPassword(false);
    }
  };

  const handleConfirmRegion = async (selectedRegionCode: string) => {
    try {
      setTokenProvider((opts?: TokenProviderOptions) => {
        const provider = getTokenRef.current;
        if (provider === undefined) {
          return Promise.resolve(null);
        }
        return provider(opts);
      });
      let token = getTokenRef.current ? await getTokenRef.current() : null;
      if (token === null || token.length === 0) {
        token = await refreshAuthToken();
      }
      const verifiedClaims = await verifyStaffMembership(token, selectedRegionCode);

      setTenantId(verifiedClaims.tenantId ?? null);
      setBackendStaffClaims({
        userId: verifiedClaims.userId,
        tenantId: verifiedClaims.tenantId,
        tenantName: verifiedClaims.tenantName,
        roles: verifiedClaims.assignedRoles,
        roleKeys: verifiedClaims.assignedRoleKeys,
        permissions: verifiedClaims.effectivePermissions,
        isSuperAdmin: verifiedClaims.isSuperAdmin === true,
        fullName: verifiedClaims.fullName ?? undefined,
        firstName: verifiedClaims.firstName ?? undefined,
        middleName: verifiedClaims.middleName ?? undefined,
        lastName: verifiedClaims.lastName ?? undefined,
        suffix: verifiedClaims.suffix ?? undefined,
      });

      await setStoredRegionCode(selectedRegionCode);
      setSelectedRegionState(selectedRegionCode);
      setIsMembershipVerified(true);
    } catch (err: unknown) {
      setTenantId(null);
      setIsMembershipVerified(false);
      const parsedMessage = parseApiError(err);
      throw new Error(parsedMessage);
    }
  };

  const signUpWithClerk = async (email: string, password: string): Promise<boolean> => {
    if (!isClerkEnabled) {
      console.error("[AuthContext] Auth configuration missing during sign-up.");
      throw new Error("Sign-up is temporarily unavailable. Please try again later.");
    }

    if (signUp === null || signUp === undefined) {
      throw new Error("Sign up service is not loaded yet. Please try again.");
    }

    try {
      const safeUsername = generateSafeUsername(undefined, undefined, email);

      let res;
      try {
        res = await signUp.password({
          emailAddress: email,
          password,
          username: safeUsername,
        });
      } catch (firstErr: unknown) {
        if (isClerkUnknownParamError(firstErr)) {
          res = await signUp.password({
            emailAddress: email,
            password,
          });
        } else {
          throw firstErr;
        }
      }

      if (res.error !== null && res.error !== undefined) {
        throw res.error;
      }

      if (signUp.status === "complete") {
        await signUp.finalize();
        return true;
      }

      await signUp.verifications.sendEmailCode();
      return false;
    } catch (err: unknown) {
      const parsedMessage = parseAuthError(err, "Unable to create account. Please try again.");
      throw new Error(parsedMessage);
    }
  };

  const verifySignUp = async (code: string) => {
    if (!isClerkEnabled) {
      console.error("[AuthContext] Auth configuration missing during sign-up verification.");
      throw new Error("Verification is temporarily unavailable. Please try again later.");
    }

    if (signUp === null || signUp === undefined) {
      throw new Error("Sign up service is not loaded yet. Please try again.");
    }

    try {
      await signUp.verifications.verifyEmailCode({ code });

      if (signUp.status === "complete") {
        await signUp.finalize();
      } else {
        console.error("[AuthContext] Incomplete sign-up status:", signUp.status);
        throw new Error("Verification could not be completed. Please try again.");
      }
    } catch (err: unknown) {
      const parsedMessage = parseAuthError(
        err,
        "Verification failed. Please check the code and try again."
      );
      throw new Error(parsedMessage);
    }
  };

  // User profile derived strictly from verified Clerk & Backend claims (never mock-authenticated)
  let user: UserProfile | null = null;
  const isAuthenticated =
    isClerkEnabled &&
    Boolean(clerkAuth.isLoaded) &&
    Boolean(clerkAuth.isSignedIn) &&
    isMembershipVerified;

  if (isClerkEnabled && Boolean(clerkAuth.isSignedIn) && clerkUser.user !== null && clerkUser.user !== undefined) {
    const cu = clerkUser.user;
    const primaryEmail = cu.primaryEmailAddress?.emailAddress ?? cu.emailAddresses[0]?.emailAddress ?? "";
    const combinedFirstLast = [cu.firstName, cu.lastName].filter(Boolean).join(" ").trim();
    const backendFullName =
      typeof backendStaffClaims.fullName === "string" && backendStaffClaims.fullName.trim().length > 0
        ? backendStaffClaims.fullName.trim()
        : [backendStaffClaims.firstName, backendStaffClaims.middleName, backendStaffClaims.lastName, backendStaffClaims.suffix]
            .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
            .join(" ")
            .trim();
    const clerkDisplayName =
      (typeof cu.fullName === "string" && cu.fullName.trim().length > 0 ? cu.fullName.trim() : "") ||
      combinedFirstLast;
    const resolvedDisplayName =
      backendFullName ||
      clerkDisplayName ||
      (typeof cu.username === "string" && cu.username.trim().length > 0 ? cu.username.trim() : "") ||
      primaryEmail ||
      "User";

    user = {
      id: backendStaffClaims.userId ?? cu.id,
      name: resolvedDisplayName,
      dbFullName: backendFullName.length > 0 ? backendFullName : undefined,
      email: primaryEmail,
      username: cu.username ?? undefined,
      firstName: backendStaffClaims.firstName ?? cu.firstName ?? undefined,
      middleName: backendStaffClaims.middleName ?? undefined,
      lastName: backendStaffClaims.lastName ?? cu.lastName ?? undefined,
      suffix: backendStaffClaims.suffix ?? undefined,
      avatarUrl: cu.imageUrl ?? undefined,
      region: selectedRegionState,
      tenantId: backendStaffClaims.tenantId,
      tenantName: backendStaffClaims.tenantName,
      roles: backendStaffClaims.roles,
      roleKeys: backendStaffClaims.roleKeys,
      permissions: backendStaffClaims.permissions,
      isSuperAdmin: backendStaffClaims.isSuperAdmin === true,
    };
  }

  const isLoading = isClerkEnabled ? !clerkAuth.isLoaded || isRestoringSession : false;

  // Show Region Selection Modal when signed in with Clerk, session check completed, and region is not yet confirmed
  const showRegionModal =
    isClerkEnabled &&
    Boolean(clerkAuth.isLoaded) &&
    Boolean(clerkAuth.isSignedIn) &&
    !isRestoringSession &&
    !isMembershipVerified;

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated,
        user,
        loginWithClerk,
        signUpWithClerk,
        verifySignUp,
        verifyMfaOtp,
        resendMfaOtp,
        mfaFactors,
        cancelMfaVerification,
        logout,
        isLoading,
        clerkUser: clerkUser.user,
      }}
    >
      {publicConfig.internalMaintenanceMode ? (
        <View style={internalMaintenanceStyles.overlayContainer}>
          <View style={internalMaintenanceStyles.card}>
            <View style={internalMaintenanceStyles.accentBar} />
            <View style={internalMaintenanceStyles.badgePill}>
              <Icon name="alert-triangle" size={14} color="#D97706" />
              <Text style={internalMaintenanceStyles.badgeText}>
                INTERNAL PORTAL • MAINTENANCE LOCKOUT
              </Text>
            </View>

            <View style={internalMaintenanceStyles.iconCircle}>
              <Icon name="lock" size={30} color="#D97706" />
            </View>

            <Text style={internalMaintenanceStyles.title}>
              {publicConfig.systemName} is Under Scheduled Maintenance
            </Text>

            <Text style={internalMaintenanceStyles.description}>
              The System Administrator has placed the portal in Maintenance Mode. All internal officer account interactions, application evaluations, Statement of Account / Order of Payment approvals, and cashier transactions are temporarily disabled until maintenance is turned off.
            </Text>

            <View style={internalMaintenanceStyles.infoBox}>
              <Icon name="info" size={16} color="#1E40AF" />
              <Text style={internalMaintenanceStyles.infoText}>
                If you are a System Administrator, use the Admin Portal System Configuration to disable Maintenance Mode. Support contact:{" "}
                <Text style={{ fontWeight: "700", color: "#0F2C59" }}>
                  {publicConfig.supportEmail}
                </Text>
              </Text>
            </View>

            <View style={internalMaintenanceStyles.buttonGroup}>
              <TouchableOpacity
                onPress={async () => {
                  setIsRefreshingMaintenance(true);
                  try {
                    await refetchPublicConfig();
                  } finally {
                    setIsRefreshingMaintenance(false);
                  }
                }}
                disabled={isRefreshingMaintenance || isCheckingConfig}
                style={internalMaintenanceStyles.primaryBtn}
                activeOpacity={0.85}
              >
                <Icon name="refresh-cw" size={15} color="#FFFFFF" />
                <Text style={internalMaintenanceStyles.primaryBtnText}>
                  {isRefreshingMaintenance ? "Checking Status..." : "Check System Status"}
                </Text>
              </TouchableOpacity>

              {Boolean(clerkAuth.isSignedIn) && (
                <TouchableOpacity
                  onPress={() => {
                    void logout();
                  }}
                  style={internalMaintenanceStyles.secondaryBtn}
                  activeOpacity={0.8}
                >
                  <Icon name="log-out" size={15} color="#475569" />
                  <Text style={internalMaintenanceStyles.secondaryBtnText}>
                    Sign Out of Officer Account
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>
      ) : (
        <>
          {children}
          {mfaFactors !== null && mfaFactors.length > 0 ? (
            <MfaOtpVerificationModal
              visible={mfaFactors !== null && mfaFactors.length > 0}
              supportedFactors={mfaFactors}
              onVerifyOtp={verifyMfaOtp}
              onResendOtp={resendMfaOtp}
              onCancel={cancelMfaVerification}
            />
          ) : null}
          {needsNewPassword ? (
            <Modal
              visible={needsNewPassword}
              transparent
              animationType="fade"
              onRequestClose={cancelMfaVerification}
            >
              <View style={idleWarningStyles.backdrop}>
                <View style={idleWarningStyles.card}>
                  <Text style={idleWarningStyles.title}>Set New Password</Text>
                  <Text style={idleWarningStyles.description}>
                    Choose a new password (at least 8 characters) to complete sign-in.
                  </Text>
                  {newPasswordError !== null ? (
                    <Text
                      style={{
                        color: "#DC2626",
                        fontSize: 12,
                        textAlign: "center",
                        marginBottom: 12,
                      }}
                    >
                      {newPasswordError}
                    </Text>
                  ) : null}
                  <TextInput
                    value={newPasswordValue}
                    onChangeText={setNewPasswordValue}
                    placeholder="New password"
                    secureTextEntry
                    editable={!isSubmittingNewPassword}
                    style={{
                      width: "100%",
                      borderWidth: 1,
                      borderColor: "#CBD5E1",
                      borderRadius: 10,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      marginBottom: 10,
                      color: "#0F172A",
                    }}
                  />
                  <TextInput
                    value={confirmNewPasswordValue}
                    onChangeText={setConfirmNewPasswordValue}
                    placeholder="Confirm password"
                    secureTextEntry
                    editable={!isSubmittingNewPassword}
                    style={{
                      width: "100%",
                      borderWidth: 1,
                      borderColor: "#CBD5E1",
                      borderRadius: 10,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      marginBottom: 16,
                      color: "#0F172A",
                    }}
                  />
                  <View style={idleWarningStyles.buttonRow}>
                    <TouchableOpacity
                      onPress={() => void handleSubmitNewPassword()}
                      disabled={isSubmittingNewPassword}
                      style={idleWarningStyles.stayBtn}
                      activeOpacity={0.85}
                    >
                      <Text style={idleWarningStyles.stayBtnText}>
                        {isSubmittingNewPassword ? "Updating..." : "Update Password"}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={cancelMfaVerification}
                      disabled={isSubmittingNewPassword}
                      style={idleWarningStyles.signOutBtn}
                      activeOpacity={0.85}
                    >
                      <Text style={idleWarningStyles.signOutBtnText}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            </Modal>
          ) : null}
          {showRegionModal ? (
            <RegionSelectionModal
              visible={showRegionModal}
              onConfirmRegion={handleConfirmRegion}
              onSignOut={logout}
            />
          ) : null}
          <Modal
            visible={idleWarningSecondsLeft !== null}
            transparent
            animationType="fade"
            onRequestClose={handleStaySignedIn}
          >
            <View style={idleWarningStyles.backdrop}>
              <View style={idleWarningStyles.card}>
                <View style={idleWarningStyles.iconCircle}>
                  <Icon name="clock" size={26} color="#D97706" />
                </View>
                <Text style={idleWarningStyles.title}>Session Expiring Soon</Text>
                <Text style={idleWarningStyles.description}>
                  For security, you will be signed out in{" "}
                  <Text style={idleWarningStyles.countdown}>
                    {idleWarningSecondsLeft ?? 0}s
                  </Text>{" "}
                  due to inactivity. Any unsaved work may be lost.
                </Text>
                <View style={idleWarningStyles.buttonRow}>
                  <TouchableOpacity
                    onPress={handleStaySignedIn}
                    style={idleWarningStyles.stayBtn}
                    activeOpacity={0.85}
                  >
                    <Text style={idleWarningStyles.stayBtnText}>Stay Signed In</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      void logout();
                    }}
                    style={idleWarningStyles.signOutBtn}
                    activeOpacity={0.85}
                  >
                    <Text style={idleWarningStyles.signOutBtnText}>Sign Out Now</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </Modal>
        </>
      )}
    </AuthContext.Provider>
  );
}

const idleWarningStyles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.65)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  card: {
    width: "100%",
    maxWidth: 420,
    alignSelf: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 24,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 14,
  },
  title: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 18,
    fontWeight: "800",
    color: "#0F172A",
    textAlign: "center",
    marginBottom: 8,
  },
  description: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    lineHeight: 20,
    color: "#475569",
    textAlign: "center",
    marginBottom: 20,
  },
  countdown: {
    fontWeight: "800",
    color: "#B45309",
  },
  buttonRow: {
    width: "100%",
    gap: 10,
  },
  stayBtn: {
    width: "100%",
    backgroundColor: "#0F2C59",
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: "center",
  },
  stayBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  signOutBtn: {
    width: "100%",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: "center",
  },
  signOutBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "600",
    color: "#475569",
  },
});

const internalMaintenanceStyles = StyleSheet.create({
  overlayContainer: {
    flex: 1,
    backgroundColor: "#0F172A",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  card: {
    width: "100%",
    maxWidth: 460,
    alignSelf: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 28,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    overflow: "hidden",
  },
  accentBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 5,
    backgroundColor: "#D97706",
  },
  badgePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#FEF3C7",
    borderColor: "#FDE68A",
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    marginBottom: 18,
    marginTop: 6,
  },
  badgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: "800",
    color: "#B45309",
    letterSpacing: 0.6,
  },
  iconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 16,
  },
  title: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 20,
    fontWeight: "800",
    color: "#0F172A",
    textAlign: "center",
    marginBottom: 10,
  },
  description: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    lineHeight: 20,
    color: "#475569",
    textAlign: "center",
    marginBottom: 18,
  },
  infoBox: {
    width: "100%",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: "#EFF6FF",
    borderColor: "#BFDBFE",
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginBottom: 22,
  },
  infoText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    lineHeight: 18,
    color: "#1E3A8A",
    flex: 1,
  },
  buttonGroup: {
    width: "100%",
    gap: 10,
  },
  primaryBtn: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#0F2C59",
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  primaryBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  secondaryBtn: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#F8FAFC",
    borderColor: "#CBD5E1",
    borderWidth: 1,
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  secondaryBtnText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: "600",
    color: "#475569",
  },
});

export function useAuthContext() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuthContext must be used within an AuthProvider");
  }
  return context;
}
