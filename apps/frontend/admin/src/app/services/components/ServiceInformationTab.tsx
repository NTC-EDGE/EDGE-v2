"use client";

import { useState, useMemo } from "react";
import {
  Info,
  Edit2,
  Trash2,
  Plus,
  Search,
  Filter,
  Folder,
  Boxes,
  X,
  Eye,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { DataTable, ColumnDef, ActionMenuItem } from "@/components/ui/data-table";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { ServiceCatalogItem } from "@/services/feesService";
import { ServiceCategory } from "@/services/catalogService";
import { ServiceInformationItem } from "@/services/serviceInformationService";

export interface ServiceInformationTabProps {
  items: ServiceInformationItem[];
  totalCount: number;
  currentPage: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  loading: boolean;
  canManage: boolean;
  onViewDetails: (item: ServiceInformationItem) => void;
  onEdit: (item: ServiceInformationItem) => void;
  onDelete: (item: ServiceInformationItem) => void;
  onAdd: () => void;
  categories: ServiceCategory[];
  services: ServiceCatalogItem[];
  filterCategoryId: string;
  filterServiceId: string;
  onFilterCategoryChange: (id: string) => void;
  onFilterServiceChange: (id: string) => void;
  onClearFilters: () => void;
  searchTerm: string;
  onSearchChange: (val: string) => void;
}

export function ServiceInformationTab({
  items,
  totalCount,
  currentPage,
  pageSize,
  onPageChange,
  onPageSizeChange,
  loading,
  canManage,
  onViewDetails,
  onEdit,
  onDelete,
  onAdd,
  categories,
  services,
  filterCategoryId,
  filterServiceId,
  onFilterCategoryChange,
  onFilterServiceChange,
  onClearFilters,
  searchTerm,
  onSearchChange,
}: ServiceInformationTabProps) {
  const [showFilters, setShowFilters] = useState(false);
  const [expandedInfoId, setExpandedInfoId] = useState<string | null>(null);
  const [expandedAvailId, setExpandedAvailId] = useState<string | null>(null);

  const scopedServices = useMemo(() => {
    if (filterCategoryId.trim().length === 0) {
      return services;
    }
    return services.filter((s) => s.serviceCategoryId === filterCategoryId);
  }, [services, filterCategoryId]);

  const handleCategoryChange = (categoryId: string) => {
    onFilterCategoryChange(categoryId);
    if (categoryId.trim().length > 0 && filterServiceId.trim().length > 0) {
      const stillMatches = services.some(
        (s) => s.id === filterServiceId && s.serviceCategoryId === categoryId
      );
      if (!stillMatches) {
        onFilterServiceChange("");
      }
    }
  };

  const selectedCategory = categories.find((c) => c.id === filterCategoryId);
  const selectedService = services.find((s) => s.id === filterServiceId);
  const hasActiveFilters =
    filterCategoryId.trim().length > 0 ||
    filterServiceId.trim().length > 0 ||
    searchTerm.trim().length > 0;

  const columns: ColumnDef<ServiceInformationItem>[] = [
    {
      key: "service",
      header: "Service & Category",
      cell: (item) => (
        <div className="flex flex-col gap-1.5 py-0.5 max-w-[260px]">
          <button
            type="button"
            onClick={() => onViewDetails(item)}
            className="text-left font-bold text-slate-900 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400 text-xs transition-colors line-clamp-2"
          >
            {item.serviceTitle || "Unlinked Service"}
          </button>
          <span className="text-[10px] w-fit px-2 py-0.5 rounded-lg border font-semibold tracking-wide text-indigo-600 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-500/10 border-indigo-200 dark:border-indigo-500/20">
            {item.categoryName || "Uncategorized"}
          </span>
        </div>
      ),
    },
    {
      key: "information",
      header: "Service Information",
      cell: (item) => {
        const isExpanded = expandedInfoId === item.id;
        const text = item.information.trim();
        const isLong = text.length > 150;
        return (
          <div className="flex flex-col gap-1 max-w-md py-1">
            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
              {isExpanded || !isLong ? text : `${text.slice(0, 150)}...`}
            </p>
            {isLong && (
              <button
                type="button"
                onClick={() => setExpandedInfoId(isExpanded ? null : item.id)}
                className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 self-start"
              >
                {isExpanded ? (
                  <>
                    <ChevronUp className="h-3 w-3" /> Show less
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3 w-3" /> Show more
                  </>
                )}
              </button>
            )}
          </div>
        );
      },
    },
    {
      key: "whoMayAvail",
      header: "Who May Avail",
      cell: (item) => {
        const isExpanded = expandedAvailId === item.id;
        const text = item.whoMayAvail.trim();
        const isLong = text.length > 150;
        return (
          <div className="flex flex-col gap-1 max-w-md py-1">
            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
              {isExpanded || !isLong ? text : `${text.slice(0, 150)}...`}
            </p>
            {isLong && (
              <button
                type="button"
                onClick={() => setExpandedAvailId(isExpanded ? null : item.id)}
                className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 self-start"
              >
                {isExpanded ? (
                  <>
                    <ChevronUp className="h-3 w-3" /> Show less
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3 w-3" /> Show more
                  </>
                )}
              </button>
            )}
          </div>
        );
      },
    },
  ];

  const getRowActions = (item: ServiceInformationItem): ActionMenuItem[] => {
    const actions: ActionMenuItem[] = [
      {
        label: "View Details",
        icon: Eye,
        onClick: () => onViewDetails(item),
      },
    ];

    if (canManage) {
      actions.push(
        {
          label: "Edit",
          icon: Edit2,
          onClick: () => onEdit(item),
        },
        {
          label: "Delete",
          icon: Trash2,
          variant: "destructive",
          onClick: () => onDelete(item),
        }
      );
    }

    return actions;
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-4">
      {/* Toolbar: Search + Filter Toggle + Add */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 max-w-xl">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              placeholder="Search service title, category, information, or eligibility..."
              value={searchTerm}
              onChange={(e) => onSearchChange(e.target.value)}
              className="w-full pl-9 pr-8 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
            {searchTerm.trim().length > 0 && (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowFilters((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
              showFilters || filterCategoryId.length > 0 || filterServiceId.length > 0
                ? "bg-indigo-50 dark:bg-indigo-500/15 border-indigo-300 dark:border-indigo-500/40 text-indigo-700 dark:text-indigo-300"
                : "bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Filters</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
            {totalCount} {totalCount === 1 ? "entry" : "entries"}
          </span>
          {canManage && (
            <button
              type="button"
              onClick={onAdd}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Service Info</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Filter Panel */}
      {showFilters && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <Folder className="w-3.5 h-3.5 text-indigo-500" />
              Category
            </label>
            <SearchableSelect
              value={filterCategoryId}
              onChange={handleCategoryChange}
              placeholder="All categories"
              searchPlaceholder="Search categories..."
              options={[
                { value: "", label: "All categories" },
                ...categories.map((cat) => ({
                  value: cat.id,
                  label: cat.name,
                })),
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <Boxes className="w-3.5 h-3.5 text-indigo-500" />
              Service
            </label>
            <SearchableSelect
              value={filterServiceId}
              onChange={onFilterServiceChange}
              placeholder="All services"
              searchPlaceholder="Search services..."
              options={[
                { value: "", label: "All services" },
                ...scopedServices.map((svc) => ({
                  value: svc.id,
                  label: svc.name,
                })),
              ]}
            />
          </div>
        </div>
      )}

      {/* Active Filter Pills */}
      {hasActiveFilters && (
        <div className="flex items-center flex-wrap gap-2">
          {selectedCategory !== undefined && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 text-indigo-700 dark:text-indigo-300 text-xs font-medium">
              Category: {selectedCategory.name}
              <button
                type="button"
                onClick={() => handleCategoryChange("")}
                className="hover:text-indigo-900 dark:hover:text-white"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          )}
          {selectedService !== undefined && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 text-indigo-700 dark:text-indigo-300 text-xs font-medium">
              Service: {selectedService.name}
              <button
                type="button"
                onClick={() => onFilterServiceChange("")}
                className="hover:text-indigo-900 dark:hover:text-white"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          )}
          {searchTerm.trim().length > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-medium">
              Search: &ldquo;{searchTerm.trim()}&rdquo;
              <button
                type="button"
                onClick={() => onSearchChange("")}
                className="hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          )}
          <button
            type="button"
            onClick={onClearFilters}
            className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline px-1"
          >
            Clear all filters
          </button>
        </div>
      )}

      {/* Data Table */}
      <DataTable
        data={items}
        columns={columns}
        loading={loading}
        getItemKey={(item) => item.id}
        rowActionMenu={getRowActions}
        pagination={
          totalCount > 0
            ? {
                currentPage,
                totalItems: totalCount,
                pageSize,
                onPageChange,
                onPageSizeChange,
              }
            : undefined
        }
        emptyState={{
          icon: <Info className="w-10 h-10 mx-auto text-slate-400 dark:text-slate-600 mb-2" />,
          title: hasActiveFilters
            ? "No matching service information found"
            : "No service information configured",
          description: hasActiveFilters
            ? "Try adjusting your search or category/service filters."
            : "Add Citizen's Charter descriptions and 'Who May Avail' eligibility details for NTC services.",
        }}
      />
    </div>
  );
}
