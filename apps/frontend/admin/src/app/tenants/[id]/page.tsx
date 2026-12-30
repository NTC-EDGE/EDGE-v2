"use client";

import React, { useState, use, useEffect } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import {
  Building2, MapPin, Users, UserCheck, Calendar, Receipt, KeyRound, Loader2, Lock
} from "lucide-react";
import { useTenantService } from "@/services/tenantService";
import { useRegionService } from "@/services/regionService";
import { useFieldOfficeService } from "@/services/fieldOfficeService";
import { useTenantMemberService } from "@/services/tenantMemberService";
import { Tenant, Region, FieldOffice } from "@edge/api";
import { AdminPageHeader } from "@/components/ui/page-header";
import { showToast } from "@/components/ui/toast-notification";
import { MembersTab } from "./components/MembersTab";
import { ExternalUsersTab } from "./components/ExternalUsersTab";
import { FieldOfficesTab } from "./components/FieldOfficesTab";
import { SchedulesTab } from "./components/SchedulesTab";
import { RolesTab } from "./components/RolesTab";
import { TransactionsTab } from "./components/TransactionsTab";

export default function TenantDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params);
  const tenantId = resolvedParams.id;
  const { useTenant } = useTenantService();
  const { data: tenantResponse, isLoading: loadingTenant } = useTenant(tenantId);

  if (loadingTenant || !tenantResponse) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-slate-500 dark:text-slate-400 gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-600 dark:text-indigo-400" />
        <p className="text-xs font-semibold">Loading tenant organization profile...</p>
      </div>
    );
  }

  return <TenantDetailContent currentTenant={tenantResponse} tenantId={tenantId} />;
}

interface TenantDetailContentProps {
  currentTenant: Tenant;
  tenantId: string;
}

function TenantDetailContent({ currentTenant, tenantId }: TenantDetailContentProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const activeTab = searchParams.get("tab") || "members";

  const handleTabChange = (newTab: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", newTab);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const [visitedTabs, setVisitedTabs] = useState<string[]>([activeTab]);
  useEffect(() => {
    if (!visitedTabs.includes(activeTab)) {
      setVisitedTabs((prev) => [...prev, activeTab]);
    }
  }, [activeTab, visitedTabs]);

  const { useRegions } = useRegionService();
  const { useFieldOffices } = useFieldOfficeService();
  const { useTenantMembers } = useTenantMemberService();
  const { useTenantClients, useTenantTransactions } = useTenantService();

  const { data: regionsResponse } = useRegions();
  const regionsList: Region[] = Array.isArray(regionsResponse)
    ? regionsResponse
    : (regionsResponse as { data?: Region[] } | undefined)?.data ?? [];

  const getRegionName = (regionId: string): string => {
    const found = regionsList.find((r) => r.id === regionId);
    return found !== undefined && found !== null ? `${found.name} (${found.code})` : "Region Office";
  };

  const getRegionCode = (regionId: string): string => {
    const found = regionsList.find((r) => r.id === regionId);
    return found !== undefined && found !== null ? found.code : "REG";
  };

  const isDataPrivacyRestricted = currentTenant.allowSystemAdminDataVisibility === false;

  const { data: fetchedMembers } = useTenantMembers(
    visitedTabs.includes("members") ? tenantId : null,
    true
  );
  const { data: fetchedFieldOfficesResponse } = useFieldOffices(tenantId, currentTenant.regionId);

  const { data: tenantClientsResponse } = useTenantClients(
    isDataPrivacyRestricted ? null : tenantId,
    1,
    1
  );
  const { data: tenantTransactionsResponse } = useTenantTransactions(
    isDataPrivacyRestricted ? null : tenantId,
    1,
    1
  );

  const fieldOfficesList: FieldOffice[] = fetchedFieldOfficesResponse ?? [];
  const staffCount = fetchedMembers !== undefined && fetchedMembers !== null ? fetchedMembers.length : (currentTenant.tenantMembersTotal ?? 0);
  const officesCount = fetchedFieldOfficesResponse !== undefined && fetchedFieldOfficesResponse !== null ? fetchedFieldOfficesResponse.length : (currentTenant.fieldOfficesCount ?? 0);
  const clientCount = tenantClientsResponse?.totalCount ?? currentTenant.clientTotal ?? 0;
  const transactionCount = tenantTransactionsResponse?.totalCount ?? 0;

  return (
    <div className="w-full space-y-6 min-w-0">
      <AdminPageHeader
        title={currentTenant.name}
        description={currentTenant.description ?? "Regional organizational tenant branch."}
        icon={Building2}
        accent="indigo"
        backHref="/tenants"
        backLabel="Tenants"
        breadcrumb={
          <span className="text-slate-900 dark:text-white font-semibold truncate">
            {currentTenant.name}
          </span>
        }
        badges={
          <>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold shrink-0 ${
                currentTenant.isActive
                  ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30"
                  : "bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/30"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  currentTenant.isActive ? "bg-emerald-500" : "bg-rose-500"
                }`}
              />
              {currentTenant.isActive ? "Active" : "Inactive"}
            </span>
            {isDataPrivacyRestricted && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold shrink-0 bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                <Lock className="w-3 h-3" />
                Privacy Restricted
              </span>
            )}
          </>
        }
        actions={
          <div className="grid grid-cols-3 gap-2 sm:flex sm:items-center bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800/80 p-2.5 sm:p-3 rounded-xl shrink-0">
            <div className="text-center px-2 sm:px-3 border-r border-slate-200 dark:border-slate-800 min-w-0">
              <p className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 truncate">Employees</p>
              <p className="text-base sm:text-lg font-extrabold text-sky-600 dark:text-sky-400">{staffCount}</p>
            </div>
            <div className="text-center px-2 sm:px-3 border-r border-slate-200 dark:border-slate-800 min-w-0">
              <p className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 truncate">Clients</p>
              {isDataPrivacyRestricted ? (
                <p className="text-xs sm:text-sm font-bold text-amber-600 dark:text-amber-400 flex items-center justify-center gap-1 pt-1">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>Private</span>
                </p>
              ) : (
                <p className="text-base sm:text-lg font-extrabold text-purple-600 dark:text-purple-400 truncate">
                  {(clientCount ?? 0).toLocaleString()}
                </p>
              )}
            </div>
            <div className="text-center px-2 sm:px-3 min-w-0">
              <p className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 truncate">Offices</p>
              <p className="text-base sm:text-lg font-extrabold text-emerald-600 dark:text-emerald-400">{officesCount}</p>
            </div>
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="font-mono text-xs text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-slate-950 px-2.5 py-1 rounded-md border border-indigo-200 dark:border-slate-800 font-semibold">
            {currentTenant.code}
          </span>
          <span className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 shrink-0" />
            <span className="break-words">{getRegionName(currentTenant.regionId)}</span>
          </span>
        </div>
      </AdminPageHeader>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-1.5 sm:p-2 flex items-center gap-1.5 sm:gap-2 overflow-x-auto shadow-sm dark:shadow-xl scrollbar-thin transition-colors duration-200">
        <button onClick={() => handleTabChange("members")} className={`px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 shrink-0 transition-all ${activeTab === "members" ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60"}`}>
          <Users className="w-4 h-4 text-sky-500 dark:text-sky-400" /> Employees ({staffCount})
        </button>
        <button onClick={() => handleTabChange("external_users")} className={`px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 shrink-0 transition-all ${activeTab === "external_users" ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60"}`}>
          <UserCheck className="w-4 h-4 text-purple-500 dark:text-purple-400" />
          {isDataPrivacyRestricted ? (
            <span className="inline-flex items-center gap-1.5">
              Clients <Lock className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
            </span>
          ) : (
            `Clients (${(clientCount ?? 0).toLocaleString()})`
          )}
        </button>
        <button onClick={() => handleTabChange("field_offices")} className={`px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 shrink-0 transition-all ${activeTab === "field_offices" ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60"}`}>
          <Building2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400" /> Offices ({officesCount})
        </button>
        <button onClick={() => handleTabChange("schedules")} className={`px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 shrink-0 transition-all ${activeTab === "schedules" ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60"}`}>
          <Calendar className="w-4 h-4 text-amber-500 dark:text-amber-400" /> Schedules
        </button>
        <button onClick={() => handleTabChange("roles_permissions")} className={`px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 shrink-0 transition-all ${activeTab === "roles_permissions" ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60"}`}>
          <KeyRound className="w-4 h-4 text-purple-500 dark:text-purple-400" /> Roles
        </button>
        <button onClick={() => handleTabChange("transactions")} className={`px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 shrink-0 transition-all ${activeTab === "transactions" ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60"}`}>
          <Receipt className="w-4 h-4 text-teal-500 dark:text-teal-400" />
          {isDataPrivacyRestricted ? (
            <span className="inline-flex items-center gap-1.5">
              Transactions <Lock className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
            </span>
          ) : (
            `Transactions (${(transactionCount ?? 0).toLocaleString()})`
          )}
        </button>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 shadow-sm dark:shadow-xl transition-colors duration-200 min-w-0 overflow-hidden">
        {activeTab === "members" && <MembersTab currentTenant={currentTenant} fieldOfficesList={fieldOfficesList} showToast={(msg: string) => showToast.success(msg)} />}
        {activeTab === "external_users" && <ExternalUsersTab currentTenant={currentTenant} getRegionName={getRegionName} getRegionCode={getRegionCode} />}
        {activeTab === "field_offices" && <FieldOfficesTab currentTenant={currentTenant} getRegionCode={getRegionCode} />}
        {activeTab === "schedules" && <SchedulesTab currentTenant={currentTenant} showToast={(msg: string) => showToast.success(msg)} />}
        {activeTab === "roles_permissions" && <RolesTab currentTenant={currentTenant} showToast={(msg: string) => showToast.success(msg)} />}
        {activeTab === "transactions" && <TransactionsTab currentTenant={currentTenant} />}
      </div>
    </div>
  );
}
