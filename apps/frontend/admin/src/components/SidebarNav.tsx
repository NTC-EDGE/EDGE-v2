"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { UserButton } from "@clerk/nextjs";
import {
  LayoutDashboard,
  MapPin,
  Building,
  Building2,
  Home,
  ShieldCheck,
  Building2 as TenantIcon,
  Menu,
  X,
  LifeBuoy,
  CircleDollarSign,
  ClipboardList,
  Megaphone,
  Sliders,
  Mail,
  Activity,
  AlertCircle,
  FileCheck,
  Boxes,
  KeyRound,
  FileText,
  MessageSquare,
} from "lucide-react";
import { useAdminScope, AdminRoleType } from "@/lib/admin-scope-context";
import { useTheme } from "@/components/theme-provider";

export function SidebarNav() {
  const pathname = usePathname();
  const { resolvedTheme } = useTheme();
  const logoSrc = resolvedTheme === "dark" ? "/white-logo.png" : "/logo.png";
  const { activeRole, isSystemAdmin, isTenantAdmin, isRegionAdmin, isSuperAdmin, currentUser } = useAdminScope();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isActive = (path: string) => pathname === path || (path !== "/" && pathname.startsWith(path));

  const roleLabel: Record<AdminRoleType, string> = {
    system_admin: isSuperAdmin ? "Super Admin (Full Access)" : "System Admin Settings",
  };

  const activeLinkClass =
    "bg-indigo-50 dark:bg-gradient-to-r dark:from-indigo-600/30 dark:to-slate-800 text-indigo-900 dark:text-white border border-indigo-200 dark:border-indigo-500/30 shadow-sm";
  const inactiveLinkClass =
    "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800/60";

  return (
    <>
      {/* Mobile Top Bar */}
      <div className="md:hidden shrink-0 flex items-center justify-between px-4 py-3 bg-slate-100 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <Image
            src="/logo.png"
            alt="NTC Logo"
            width={120}
            height={32}
            className="block dark:hidden h-7 w-auto object-contain"
            priority
          />
          <Image
            src="/footer-logo.png"
            alt="NTC Logo"
            width={120}
            height={32}
            className="hidden dark:block h-7 w-auto object-contain"
            priority
          />
          <span className={`text-[10px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded ${
            isSuperAdmin
              ? "text-amber-500 dark:text-amber-400 bg-amber-500/10 border border-amber-500/30"
              : "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20"
          }`}>
            {isSuperAdmin ? "SuperAdmin" : "Admin"}
          </span>
        </div>
        <button
          onClick={() => setMobileOpen(!mobileOpen)}
          className="p-2 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
          aria-label="Toggle menu"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile Drawer Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px] md:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar Navigation */}
      <aside
        className={`bg-slate-50/95 dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex-col flex-shrink-0 transition-colors duration-200 md:flex md:static md:inset-auto md:z-auto md:h-auto md:w-72 md:max-w-none md:shadow-none ${
          mobileOpen
            ? "fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] h-full flex shadow-2xl"
            : "hidden"
        }`}
      >
        {/* Mobile Drawer Header */}
        <div className="flex md:hidden h-14 shrink-0 items-center justify-between px-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2 min-w-0">
            <Image
              src="/logo.png"
              alt="NTC Logo"
              width={110}
              height={30}
              className="block dark:hidden h-6 w-auto object-contain"
              priority
            />
            <Image
              src="/footer-logo.png"
              alt="NTC Logo"
              width={110}
              height={30}
              className="hidden dark:block h-6 w-auto object-contain"
              priority
            />
            <span className={`text-[10px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded shrink-0 ${
              isSuperAdmin
                ? "text-amber-500 dark:text-amber-400 bg-amber-500/10 border border-amber-500/30"
                : "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20"
            }`}>
              {isSuperAdmin ? "SuperAdmin" : "Admin"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 shrink-0"
            aria-label="Close navigation menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Sidebar Brand Header (Desktop only - Mobile uses Top Bar & Drawer Header) */}
        <div className="hidden md:flex h-16 shrink-0 items-center justify-between px-5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Image
              src="/logo.png"
              alt="NTC Logo"
              width={140}
              height={38}
              className="block dark:hidden h-8 w-auto object-contain"
              priority
            />
            <Image
              src="/footer-logo.png"
              alt="NTC Logo"
              width={140}
              height={38}
              className="hidden dark:block h-8 w-auto object-contain"
              priority
            />
            <span className={`text-[10px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded ${
              isSuperAdmin
                ? "text-amber-500 dark:text-amber-400 bg-amber-500/10 border border-amber-500/30"
                : "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20"
            }`}>
              {isSuperAdmin ? "SuperAdmin" : "Admin"}
            </span>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-4 py-3 space-y-6 overflow-y-auto">
          {/* Main Group */}
          <div className="space-y-1">
            <Link
              href="/"
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                isActive("/") && pathname === "/" ? activeLinkClass : inactiveLinkClass
              }`}
            >
              <LayoutDashboard className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
              <span>Dashboard</span>
            </Link>
          </div>

          {/* Tech Support & Helpdesk Group */}
          <div className="space-y-1">
            <div className="px-3 pb-1">
              <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest">Tech Support & Diagnostics</p>
            </div>

            <Link
              href="/support-users"
              onClick={() => setMobileOpen(false)}
              className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                isActive("/support-users") ? activeLinkClass : inactiveLinkClass
              }`}
            >
              <div className="flex items-center gap-3">
                <LifeBuoy className="h-4 w-4 text-cyan-500 dark:text-cyan-400" />
                <span>Global User Directory</span>
              </div>
              <span className="text-[10px] px-2 py-0.5 rounded-md bg-cyan-500/10 text-cyan-600 dark:text-cyan-300 border border-cyan-500/20 font-mono">Support</span>
            </Link>

            <Link
              href="/audit-logs"
              onClick={() => setMobileOpen(false)}
              className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                isActive("/audit-logs") ? activeLinkClass : inactiveLinkClass
              }`}
            >
              <div className="flex items-center gap-3">
                <Activity className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
                <span>Audit Logs</span>
              </div>
              <span className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border border-emerald-500/20 font-mono">Logs</span>
            </Link>

            <Link
              href="/error-logs"
              onClick={() => setMobileOpen(false)}
              className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                isActive("/error-logs") ? activeLinkClass : inactiveLinkClass
              }`}
            >
              <div className="flex items-center gap-3">
                <AlertCircle className="h-4 w-4 text-rose-500 dark:text-rose-400" />
                <span>Error Logs</span>
              </div>
              <span className="text-[10px] px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-600 dark:text-rose-300 border border-rose-500/20 font-mono">Errors</span>
            </Link>

            <Link
              href="/feedback"
              onClick={() => setMobileOpen(false)}
              className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                isActive("/feedback") ? activeLinkClass : inactiveLinkClass
              }`}
            >
              <div className="flex items-center gap-3">
                <MessageSquare className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
                <span>Client Feedbacks</span>
              </div>
              <span className="text-[10px] px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border border-indigo-500/20 font-mono">Reports</span>
            </Link>
          </div>

          {/* System Admin Configurations Group */}
          <div className="space-y-1">
            <div className="px-3 pb-1">
              <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest">Admin Configurations</p>
            </div>

            {isRegionAdmin && (
              <Link
                href="/tenants"
                onClick={() => setMobileOpen(false)}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  isActive("/tenants") ? activeLinkClass : inactiveLinkClass
                }`}
              >
                <div className="flex items-center gap-3">
                  <TenantIcon className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
                  <span>Tenants & Branches</span>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono">System/Region</span>
              </Link>
            )}

            {isSystemAdmin && (
              <Link
                href="/services"
                onClick={() => setMobileOpen(false)}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  isActive("/services") ? activeLinkClass : inactiveLinkClass
                }`}
              >
                <div className="flex items-center gap-3">
                  <Boxes className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
                  <span>Services</span>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono">System</span>
              </Link>
            )}

            {isSystemAdmin && (
              <Link
                href="/announcements"
                onClick={() => setMobileOpen(false)}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  isActive("/announcements") ? activeLinkClass : inactiveLinkClass
                }`}
              >
                <div className="flex items-center gap-3">
                  <Megaphone className="h-4 w-4 text-purple-500 dark:text-purple-400" />
                  <span>Announcements</span>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono">System</span>
              </Link>
            )}

            {isSystemAdmin && (
              <Link
                href="/notification-templates"
                onClick={() => setMobileOpen(false)}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  isActive("/notification-templates") ? activeLinkClass : inactiveLinkClass
                }`}
              >
                <div className="flex items-center gap-3">
                  <Mail className="h-4 w-4 text-cyan-500 dark:text-cyan-400" />
                  <span>Email Templates</span>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono">System</span>
              </Link>
            )}

            {isSystemAdmin && (
              <Link
                href="/fees"
                onClick={() => setMobileOpen(false)}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  isActive("/fees") ? activeLinkClass : inactiveLinkClass
                }`}
              >
                <div className="flex items-center gap-3">
                  <CircleDollarSign className="h-4 w-4 text-amber-500 dark:text-amber-400" />
                  <span>Fees</span>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono">System</span>
              </Link>
            )}

            {(isSystemAdmin || isTenantAdmin || isRegionAdmin) && (
              <Link
                href="/soa-notes"
                onClick={() => setMobileOpen(false)}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  isActive("/soa-notes") ? activeLinkClass : inactiveLinkClass
                }`}
              >
                <div className="flex items-center gap-3">
                  <FileText className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
                  <span>SOA Notes</span>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono">System</span>
              </Link>
            )}

            {isSystemAdmin && (
              <Link
                href="/form-builder"
                onClick={() => setMobileOpen(false)}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  isActive("/form-builder") ? activeLinkClass : inactiveLinkClass
                }`}
              >
                <div className="flex items-center gap-3">
                  <ClipboardList className="h-4 w-4 text-violet-500 dark:text-violet-400" />
                  <span>Form Builder</span>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono">System</span>
              </Link>
            )}

            {isSystemAdmin && (
              <Link
                href="/roles-permissions"
                onClick={() => setMobileOpen(false)}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  isActive("/roles-permissions") ? activeLinkClass : inactiveLinkClass
                }`}
              >
                <div className="flex items-center gap-3">
                  <KeyRound className="h-4 w-4 text-purple-500 dark:text-purple-400" />
                  <span>Roles &amp; Permissions</span>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono">System</span>
              </Link>
            )}

            {isSystemAdmin && (
              <Link
                href="/system-config"
                onClick={() => setMobileOpen(false)}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  isActive("/system-config") ? activeLinkClass : inactiveLinkClass
                }`}
              >
                <div className="flex items-center gap-3">
                  <Sliders className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
                  <span>System Configuration</span>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono">System</span>
              </Link>
            )}
          </div>

          {/* Geographics Reference Group */}
          <div className="space-y-1">
            <div className="px-3 pb-1">
              <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest">Geographic References</p>
            </div>

            <Link
              href="/regions"
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                isActive("/regions") ? activeLinkClass : inactiveLinkClass
              }`}
            >
              <MapPin className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              <span>Regions</span>
            </Link>

            <Link
              href="/provinces"
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                isActive("/provinces") ? activeLinkClass : inactiveLinkClass
              }`}
            >
              <Building className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              <span>Provinces</span>
            </Link>

            <Link
              href="/municipalities"
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                isActive("/municipalities") ? activeLinkClass : inactiveLinkClass
              }`}
            >
              <Building2 className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              <span>Municipalities</span>
            </Link>

            <Link
              href="/barangays"
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                isActive("/barangays") ? activeLinkClass : inactiveLinkClass
              }`}
            >
              <Home className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              <span>Barangays</span>
            </Link>
          </div>
        </nav>

        {/* Sidebar Footer */}
        <div className="shrink-0 p-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-100/60 dark:bg-slate-900/60">
          <div className="flex items-center gap-3 overflow-hidden">
            <UserButton />
            <div className="text-left overflow-hidden">
              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{roleLabel[activeRole]}</p>
              <p className={`text-[10px] font-mono truncate ${isSuperAdmin ? "text-amber-600 dark:text-amber-400 font-semibold" : "text-emerald-600 dark:text-emerald-400"}`}>
                {isSuperAdmin ? "⚡ Full CRUD Access" : "NTC EDGE Portal"}
              </p>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
