import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ClerkProvider, UserButton } from "@clerk/nextjs";
import { AdminScopeProvider } from "@/lib/admin-scope-context";
import { SidebarNav } from "@/components/SidebarNav";
import { BackendStatusIndicator } from "@/components/BackendStatusIndicator";
import { ForbiddenAccessToast } from "@/components/ForbiddenAccessToast";
import { ThemeProvider, themeInitScript } from "@/components/theme-provider";
import { ThemeToggle } from "@/components/ThemeToggle";

import { AdminAppLayout } from "@/components/AdminAppLayout";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "NTC EDGE | System Administration & Configurations",
  description: "Administrative portal for managing tenants, tenant members, regional settings, fee rules, and geographics.",
};

const ADMIN_CLERK_LOCALIZATION = {
  unstable__errors: {
    form_password_incorrect: "Incorrect email or password. Please try again.",
    form_identifier_not_found:
      "We couldn't find an account matching those details. Please check and try again.",
    not_allowed_access:
      "Your account is not authorized to sign in here. Please contact your system administrator.",
    strategy_for_user_invalid:
      "This sign-in method is not available for your account. Try another sign-in option.",
    form_code_incorrect: "The verification code is incorrect. Please check and try again.",
    verification_expired: "Your verification code has expired. Please request a new code.",
    verification_failed: "Verification failed. Please request a new code and try again.",
    too_many_requests: "Too many attempts. Please wait a moment and try again.",
    session_exists: "You are already signed in. Please refresh the page to continue.",
    user_locked:
      "Your account is temporarily locked due to too many failed attempts. Please try again later.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <ClerkProvider afterSignOutUrl="/sign-in" localization={ADMIN_CLERK_LOCALIZATION}>
      <html
        lang="en"
        className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
        suppressHydrationWarning
      >
        <head>
          <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        </head>
        <body className="h-full bg-background text-foreground antialiased flex flex-col overflow-hidden transition-colors duration-200">
          <ThemeProvider>
            <AdminScopeProvider>
              <AdminAppLayout>{children}</AdminAppLayout>
            </AdminScopeProvider>
          </ThemeProvider>
        </body>
      </html>
    </ClerkProvider>
  );
}
