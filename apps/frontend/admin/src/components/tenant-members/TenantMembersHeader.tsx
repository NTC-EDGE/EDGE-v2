import React from "react";
import { Users, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AdminPageHeader } from "@/components/ui/page-header";

interface TenantMembersHeaderProps {
  canManage: boolean;
  onOpenAssign: () => void;
}

export function TenantMembersHeader({ canManage, onOpenAssign }: TenantMembersHeaderProps) {
  return (
    <AdminPageHeader
      title="Tenant Members & Field Staff"
      description="Assign users to tenants or field offices and manage roles, divisions, and positions."
      icon={Users}
      accent="sky"
      actions={
        canManage ? (
          <Button
            onClick={onOpenAssign}
            className="bg-sky-600 hover:bg-sky-500 text-white font-semibold shadow-sm px-4 py-2.5 rounded-xl flex items-center gap-2 shrink-0"
          >
            <UserPlus className="w-4 h-4" /> Assign New Member
          </Button>
        ) : undefined
      }
    />
  );
}
