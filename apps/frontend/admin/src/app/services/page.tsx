"use client";

import { Suspense } from "react";
import { Boxes, Plus, Search, Settings2, Link2, ClipboardList, FolderPlus, Layers, BookOpen, Info, Loader2 } from "lucide-react";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { ToastNotification } from "@/components/ui/toast-notification";
import { PageForbiddenState } from "@/components/PageForbiddenState";
import { Button } from "@/components/ui/button";

// Import custom hook
import { useServicesPage, TabType } from "./hooks/useServicesPage";

// Import subcomponents
import { ServiceCategoryDialog } from "./components/ServiceCategoryDialog";
import { CatalogServiceDialog } from "./components/CatalogServiceDialog";
import { ServiceVariantDialog } from "./components/ServiceVariantDialog";
import { RequirementCatalogDialog } from "./components/RequirementCatalogDialog";
import { MappingDialog } from "./components/MappingDialog";
import { CatalogServicesTab } from "./components/CatalogServicesTab";
import { ServiceVariantsTab } from "./components/ServiceVariantsTab";
import { RequirementsCatalogTab } from "./components/RequirementsCatalogTab";
import { ServiceRequirementsTab } from "./components/ServiceRequirementsTab";
import { ServiceCatalogElementsTab } from "./components/ServiceCatalogElementsTab";
import { ServiceElementsTab } from "./components/ServiceElementsTab";
import { VariantElementDialog } from "./components/VariantElementDialog";
import { ServiceNotesTab } from "./components/ServiceNotesTab";
import { ServiceInformationTab } from "./components/ServiceInformationTab";
import { ServiceInformationDialog } from "./components/ServiceInformationDialog";
import { ServiceInformationDetailsDialog } from "./components/ServiceInformationDetailsDialog";
import { ElementDialog } from "./components/ElementDialog";
import { NoteDialog } from "./components/NoteDialog";

function ServicesPageContent() {
  const p = useServicesPage();

  if (p.forbidden) return <PageForbiddenState />;

  const allTabs: { key: TabType; label: string }[] = [
    { key: "services", label: "Services" },
    { key: "variants", label: "Service Variants" },
    { key: "requirements", label: "Requirements" },
    { key: "service-requirements", label: "Requirement Mappings" },
    { key: "elements", label: "Elements" },
    { key: "variant-elements", label: "Element Mappings" },
    { key: "notes", label: "Service Notes" },
    { key: "service-information", label: "Service Information" },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white font-sans transition-colors duration-200">
      <div className="border-b border-slate-200 dark:border-slate-900 bg-white/80 dark:bg-slate-900/50 backdrop-blur-md px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 md:sticky md:top-0 z-20 transition-colors duration-200">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <Boxes className="h-5 w-5 text-indigo-500 shrink-0" /> Services
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">Configure service directories, forms, checklists, elements, notes, and document verification rules.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {p.activeTab === "services" && (
            <>
              <Button onClick={() => { p.setEditingCategory(null); p.setIsCategoryModalOpen(true); }} variant="outline" className="text-xs py-1.5 h-auto">
                <FolderPlus className="h-3.5 w-3.5 mr-1" /> New Category
              </Button>
              <Button onClick={() => { p.setEditingService(null); p.setIsServiceModalOpen(true); }} className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs py-1.5 h-auto">
                <Plus className="h-3.5 w-3.5 mr-1" /> New Service
              </Button>
            </>
          )}
          {p.activeTab === "variants" && (
            <Button onClick={() => { p.setEditingVariant(null); p.setMappingServiceId(p.servicesRaw.length > 0 ? p.servicesRaw[0].id : ""); p.setIsVariantModalOpen(true); }} className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs py-1.5 h-auto">
              <Settings2 className="h-3.5 w-3.5 mr-1" /> New Variant
            </Button>
          )}
          {p.activeTab === "requirements" && (
            <Button onClick={() => { p.setEditingReq(null); p.setIsReqModalOpen(true); }} className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs py-1.5 h-auto">
              <ClipboardList className="h-3.5 w-3.5 mr-1" /> New Requirement
            </Button>
          )}
          {p.activeTab === "service-requirements" && (
            <Button onClick={() => { p.setEditingMapping(null); p.setIsMappingFormOpen(true); }} className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs py-1.5 h-auto">
              <Link2 className="h-3.5 w-3.5 mr-1" /> Link Requirement
            </Button>
          )}
          {p.activeTab === "elements" && (
            <Button onClick={() => { p.setEditingElement(null); p.setIsElementModalOpen(true); }} className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs py-1.5 h-auto">
              <Layers className="h-3.5 w-3.5 mr-1" /> New Element
            </Button>
          )}
          {p.activeTab === "variant-elements" && (
            <Button onClick={() => { p.setEditingVarElement(null); p.setIsVarElementModalOpen(true); }} className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs py-1.5 h-auto">
              <Layers className="h-3.5 w-3.5 mr-1" /> Link Element
            </Button>
          )}
          {p.activeTab === "notes" && (
            <Button onClick={() => { p.setEditingNote(null); p.setIsNoteModalOpen(true); }} className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs py-1.5 h-auto">
              <BookOpen className="h-3.5 w-3.5 mr-1" /> Add Note
            </Button>
          )}
          {p.activeTab === "service-information" && (
            <Button onClick={() => { p.setEditingServiceInfo(null); p.setIsServiceInfoModalOpen(true); }} className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs py-1.5 h-auto">
              <Info className="h-3.5 w-3.5 mr-1" /> Add Service Info
            </Button>
          )}
        </div>
      </div>

      <div className="border-b border-slate-200 dark:border-slate-900 bg-slate-100/50 dark:bg-slate-900/30 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 flex-wrap transition-colors duration-200">
        <div className="flex items-center gap-1 bg-slate-200/60 dark:bg-slate-950 p-0.5 rounded-xl border border-slate-300/60 dark:border-slate-800 flex-wrap">
          {allTabs.map((tab) => (
            <button
              key={tab.key}
              onClick={() => p.setActiveTab(tab.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                p.activeTab === tab.key ? "bg-indigo-600 text-white shadow" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Global Search bar */}
        {p.activeTab !== "service-requirements" && p.activeTab !== "variant-elements" && p.activeTab !== "notes" && p.activeTab !== "service-information" && (
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              placeholder={`Search ${p.activeTab}...`}
              value={
                p.activeTab === "services" ? p.servicesSearch
                : p.activeTab === "variants" ? p.variantsSearch
                : p.activeTab === "requirements" ? p.requirementsSearch
                : p.activeTab === "elements" ? p.elementsSearch
                : ""
              }
              onChange={(e) => {
                const val = e.target.value;
                if (p.activeTab === "services") { p.setServicesSearch(val); p.setServicesPage(1); }
                else if (p.activeTab === "variants") { p.setVariantsSearch(val); p.setVariantsPage(1); }
                else if (p.activeTab === "requirements") { p.setRequirementsSearch(val); p.setRequirementsPage(1); }
                else if (p.activeTab === "elements") { p.setElementsSearch(val); p.setElementsPage(1); }
              }}
              className="w-full pl-9 pr-3 py-1.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>
        )}
      </div>

      {p.activeTab === "services" && (
        <CatalogServicesTab
          categories={p.categories} selectedCategoryId={p.selectedCategoryId} onSelectCategoryId={p.setSelectedCategoryId}
          onEditCategory={p.handleOpenEditCategory} onDeleteCategory={p.setDeletingCategoryId}
          loadingServices={p.loadingServices} pagedServices={p.pagedServices} filteredServices={p.filteredServices}
          servicesPage={p.servicesPage} pageSize={p.pageSize} onPageChange={p.setServicesPage} onPageSizeChange={p.setPageSize}
          onEditService={p.handleOpenEditService} onDeleteService={p.setDeletingServiceId}
        />
      )}

      {p.activeTab === "variants" && (
        <ServiceVariantsTab
          loadingVariants={p.loadingVariants}
          pagedVariants={p.pagedVariants}
          totalCount={p.variantsTotalCount}
          variantsPage={p.variantsPage}
          pageSize={p.pageSize}
          onPageChange={p.setVariantsPage}
          onPageSizeChange={p.setPageSize}
          onEditVariant={p.handleOpenEditVariant}
          onDeleteVariant={p.setDeletingVariantId}
          categories={p.categories}
          services={p.servicesForNotes}
          filterCategoryId={p.variantsFilterCategoryId}
          onFilterCategoryChange={(catId) => { p.setVariantsFilterCategoryId(catId); p.setVariantsPage(1); }}
          filterServiceId={p.variantsFilterServiceId}
          onFilterServiceChange={(svcId) => { p.setVariantsFilterServiceId(svcId); p.setVariantsPage(1); }}
          searchTerm={p.variantsSearch}
          onSearchChange={(val) => { p.setVariantsSearch(val); p.setVariantsPage(1); }}
          onClearFilters={() => { p.setVariantsFilterCategoryId(""); p.setVariantsFilterServiceId(""); p.setVariantsSearch(""); p.setVariantsPage(1); }}
        />
      )}

      {p.activeTab === "requirements" && (
        <RequirementsCatalogTab
          loadingReqs={p.loadingReqs}
          pagedRequirements={p.pagedRequirements}
          totalCount={p.requirementsTotalCount}
          requirementsPage={p.requirementsPage}
          pageSize={p.pageSize}
          onPageChange={p.setRequirementsPage}
          onPageSizeChange={p.setPageSize}
          searchTerm={p.requirementsSearch}
          onSearchChange={(val) => { p.setRequirementsSearch(val); p.setRequirementsPage(1); }}
          onEditRequirement={p.handleOpenEditRequirement}
          onDeleteRequirement={p.setDeletingReqId}
        />
      )}

      {p.activeTab === "service-requirements" && (
        <ServiceRequirementsTab
          categories={p.categories}
          services={p.services}
          filteredServices={p.filteredServices}
          servicesSearch={p.servicesSearch}
          onServicesSearchChange={p.setServicesSearch}
          mappingServiceId={p.mappingServiceId}
          onSelectMappingServiceId={p.setMappingServiceId}
          mappingVariants={p.mappingVariants}
          mappingVariantId={p.mappingVariantId}
          onSelectMappingVariantId={p.setMappingVariantId}
          requirements={p.requirements}
          onOpenLinkMapping={() => { p.setEditingMapping(null); p.setIsMappingFormOpen(true); }}
          onOpenCreateVariant={(svcId) => { p.setEditingVariant(null); p.setMappingServiceId(svcId); p.setIsVariantModalOpen(true); }}
          loadingServiceReqs={p.loadingServiceReqs}
          serviceRequirements={p.serviceRequirements}
          onEditMapping={p.handleOpenEditMapping}
          onToggleMandatory={p.handleToggleMappingRequired}
          onDeleteMapping={p.setDeletingMappingId}
          loadingAllMapped={p.loadingAllMapped}
          pagedFlatMappings={p.pagedFlatMappings}
          filteredFlatMappings={p.filteredFlatMappings}
          flatMappingsPage={p.flatMappingsPage}
          flatMappingsSearch={p.flatMappingsSearch}
          onFlatMappingsSearchChange={p.setFlatMappingsSearch}
          pageSize={p.pageSize}
          onPageChange={p.setFlatMappingsPage}
          onPageSizeChange={p.setPageSize}
          canManage={!p.forbidden}
        />
      )}

      {p.activeTab === "elements" && (
        <ServiceElementsTab
          elements={p.elements}
          totalCount={p.elementsTotalCount}
          currentPage={p.elementsPage}
          pageSize={p.pageSize}
          onPageChange={p.setElementsPage}
          onPageSizeChange={p.setPageSize}
          loading={p.loadingElements}
          canManage={!p.forbidden}
          onEdit={p.handleOpenEditElement}
          onDelete={(el) => p.setDeletingElementId(el.id)}
          onAdd={() => { p.setEditingElement(null); p.setIsElementModalOpen(true); }}
        />
      )}

      {p.activeTab === "variant-elements" && (
        <ServiceCatalogElementsTab
          categories={p.categories}
          services={p.servicesRaw}
          filteredServices={p.filteredServices}
          servicesSearch={p.servicesSearch}
          onServicesSearchChange={p.setServicesSearch}
          elementsSearch={p.elementsSearch}
          onElementsSearchChange={(val) => { p.setElementsSearch(val); p.setVarElementsPage(1); }}
          mappingServiceId={p.mappingServiceId}
          onSelectMappingServiceId={p.setMappingServiceId}
          mappingVariants={p.mappingVariants}
          mappingVariantId={p.mappingVariantId}
          onSelectMappingVariantId={p.setMappingVariantId}
          elements={p.serviceVariantElements}
          totalCount={p.varElementsTotalCount}
          currentPage={p.varElementsPage}
          pageSize={p.pageSize}
          onPageChange={p.setVarElementsPage}
          onPageSizeChange={p.setPageSize}
          loadingElements={p.loadingVarElements}
          canManage={!p.forbidden}
          onAddElement={() => { p.setEditingVarElement(null); p.setIsVarElementModalOpen(true); }}
          onEditElement={p.handleOpenEditVarElement}
          onDeleteElement={p.setDeletingVarElementId}
        />
      )}

      {p.activeTab === "notes" && (
        <ServiceNotesTab
          notes={p.notes}
          totalCount={p.notesTotalCount}
          currentPage={p.notesPage}
          pageSize={p.pageSize}
          onPageChange={p.setNotesPage}
          onPageSizeChange={p.setPageSize}
          loading={p.loadingNotes}
          canManage={!p.forbidden}
          onEdit={p.handleOpenEditNote}
          onDelete={(n) => p.setDeletingNoteId(n.id)}
          onAdd={() => { p.setEditingNote(null); p.setIsNoteModalOpen(true); }}
          categories={p.categories}
          services={p.servicesForNotes}
          variants={p.variantsForNotesFilter}
          filterServiceId={p.notesFilterServiceId}
          filterServiceVariantId={p.notesFilterVariantId}
          onFilterServiceChange={p.setNotesFilterServiceId}
          onFilterVariantChange={p.setNotesFilterVariantId}
          onClearFilters={() => { p.setNotesFilterServiceId(""); p.setNotesFilterVariantId(""); }}
          searchTerm={p.notesSearch}
          onSearchChange={(val) => { p.setNotesSearch(val); p.setNotesPage(1); }}
        />
      )}

      {p.activeTab === "service-information" && (
        <ServiceInformationTab
          items={p.serviceInfos}
          totalCount={p.serviceInfosTotalCount}
          currentPage={p.serviceInfoPage}
          pageSize={p.pageSize}
          onPageChange={p.setServiceInfoPage}
          onPageSizeChange={p.setPageSize}
          loading={p.loadingServiceInfos}
          canManage={!p.forbidden}
          onViewDetails={(item) => p.setViewingServiceInfo(item)}
          onEdit={p.handleOpenEditServiceInfo}
          onDelete={(item) => p.setDeletingServiceInfoId(item.id)}
          onAdd={() => { p.setEditingServiceInfo(null); p.setIsServiceInfoModalOpen(true); }}
          categories={p.categories}
          services={p.servicesForNotes}
          filterCategoryId={p.serviceInfoFilterCategoryId}
          filterServiceId={p.serviceInfoFilterServiceId}
          onFilterCategoryChange={(catId) => { p.setServiceInfoFilterCategoryId(catId); p.setServiceInfoPage(1); }}
          onFilterServiceChange={(svcId) => { p.setServiceInfoFilterServiceId(svcId); p.setServiceInfoPage(1); }}
          onClearFilters={() => {
            p.setServiceInfoFilterCategoryId("");
            p.setServiceInfoFilterServiceId("");
            p.setServiceInfoSearch("");
            p.setServiceInfoPage(1);
          }}
          searchTerm={p.serviceInfoSearch}
          onSearchChange={(val) => { p.setServiceInfoSearch(val); p.setServiceInfoPage(1); }}
        />
      )}

      {/* Dialog Subcomponents */}
      <ServiceCategoryDialog isOpen={p.isCategoryModalOpen} onClose={() => p.setIsCategoryModalOpen(false)} onSubmit={p.handleCategorySubmit} editingCategory={p.editingCategory} isSubmitting={p.isCategorySubmitting} />
      <CatalogServiceDialog isOpen={p.isServiceModalOpen} onClose={() => p.setIsServiceModalOpen(false)} onSubmit={p.handleServiceSubmit} editingService={p.editingService} isSubmitting={p.isServiceSubmitting} categories={p.categories} tenants={p.tenants} />
      <ServiceVariantDialog isOpen={p.isVariantModalOpen} onClose={() => p.setIsVariantModalOpen(false)} onSubmit={p.handleVariantSubmit} editingVariant={p.editingVariant} isSubmitting={p.isVariantSubmitting} services={p.servicesRaw} allVariants={p.allVariants} initialServiceId={p.mappingServiceId} />
      <RequirementCatalogDialog isOpen={p.isReqModalOpen} onClose={() => p.setIsReqModalOpen(false)} onSubmit={p.handleReqSubmit} editingReq={p.editingReq} isSubmitting={p.isReqSubmitting} />
      <MappingDialog isOpen={p.isMappingFormOpen} onClose={() => p.setIsMappingFormOpen(false)} onSubmit={p.handleMappingSubmit} editingMapping={p.editingMapping} isSubmitting={p.isMappingSubmitting} services={p.servicesRaw} allVariants={p.allVariants} availableRequirements={p.requirements} activeTab={p.activeTab} mappingServiceId={p.mappingServiceId} mappingVariantId={p.mappingVariantId} mappingVariants={p.mappingVariants} />
      <ElementDialog isOpen={p.isElementModalOpen} onClose={() => p.setIsElementModalOpen(false)} onSubmit={p.handleElementSubmit} editingElement={p.editingElement} isSubmitting={p.isElementSubmitting} />
      <VariantElementDialog
        isOpen={p.isVarElementModalOpen}
        onClose={() => p.setIsVarElementModalOpen(false)}
        onSubmit={p.handleVarElementSubmit}
        editingElement={p.editingVarElement}
        isSubmitting={p.isVarElementSubmitting}
        services={p.servicesRaw}
        allVariants={p.allVariants}
        availableElements={p.elements}
        activeTab={p.activeTab}
        mappingServiceId={p.mappingServiceId}
        mappingVariantId={p.mappingVariantId}
        mappingVariants={p.mappingVariants}
      />
      <NoteDialog isOpen={p.isNoteModalOpen} onClose={() => p.setIsNoteModalOpen(false)} onSubmit={p.handleNoteSubmit} editingNote={p.editingNote} isSubmitting={p.isNoteSubmitting} services={p.servicesForNotes} variants={p.allVariants} />
      <ServiceInformationDialog
        isOpen={p.isServiceInfoModalOpen}
        onClose={() => { p.setIsServiceInfoModalOpen(false); p.setEditingServiceInfo(null); }}
        onSubmit={p.handleServiceInfoSubmit}
        editingItem={p.editingServiceInfo}
        isSubmitting={p.isServiceInfoSubmitting}
        categories={p.categories}
        services={p.servicesForNotes}
      />
      <ServiceInformationDetailsDialog
        item={p.viewingServiceInfo}
        onClose={() => p.setViewingServiceInfo(null)}
        onEdit={p.handleOpenEditServiceInfo}
        canManage={!p.forbidden}
      />

      {/* Action Confirmation Dialogs */}
      <ConfirmActionDialog isOpen={p.deletingCategoryId !== null} onClose={() => p.setDeletingCategoryId(null)} onConfirm={p.handleDeleteCategoryConfirm} title="Delete Service Category" description="Are you sure you want to delete this service category? Categories with existing associated services cannot be deleted." confirmLabel="Delete Category" cancelLabel="Cancel" />
      <ConfirmActionDialog isOpen={p.deletingServiceId !== null} onClose={() => p.setDeletingServiceId(null)} onConfirm={p.handleDeleteServiceConfirm} title="Delete Catalog Service" description="Are you sure you want to delete this catalog service? Services with existing variants or configurations cannot be deleted." confirmLabel="Delete Service" cancelLabel="Cancel" />
      <ConfirmActionDialog isOpen={p.deletingVariantId !== null} onClose={() => p.setDeletingVariantId(null)} onConfirm={p.handleDeleteVariantConfirm} title="Delete Service Variant" description="Are you sure you want to delete this service variant? Variants with linked checklist items cannot be deleted." confirmLabel="Delete Variant" cancelLabel="Cancel" />
      <ConfirmActionDialog isOpen={p.deletingReqId !== null} onClose={() => p.setDeletingReqId(null)} onConfirm={p.handleDeleteReqConfirm} title="Delete Requirement" description="Are you sure you want to delete this catalog requirement? Requirements actively mapped to variants will fail to delete." confirmLabel="Delete Requirement" cancelLabel="Cancel" />
      <ConfirmActionDialog isOpen={p.deletingMappingId !== null} onClose={() => p.setDeletingMappingId(null)} onConfirm={p.handleDeleteMappingConfirm} title="Unlink Requirement" description="Are you sure you want to unlink this requirement from the service variant? This will remove it from the citizen's checklist." confirmLabel="Unlink Requirement" cancelLabel="Cancel" />
      <ConfirmActionDialog isOpen={p.deletingElementId !== null} onClose={() => p.setDeletingElementId(null)} onConfirm={p.handleDeleteElementConfirm} title="Delete Element" description="Are you sure you want to delete this exam element? This may affect variant element fee mappings." confirmLabel="Delete Element" cancelLabel="Cancel" />
      <ConfirmActionDialog isOpen={p.deletingVarElementId !== null} onClose={() => p.setDeletingVarElementId(null)} onConfirm={p.handleDeleteVarElementConfirm} title="Delete Variant Element" description="Are you sure you want to delete this variant exam element? This cannot be undone." confirmLabel="Delete Element" cancelLabel="Cancel" />
      <ConfirmActionDialog isOpen={p.deletingNoteId !== null} onClose={() => p.setDeletingNoteId(null)} onConfirm={p.handleDeleteNoteConfirm} title="Delete Note" description="Are you sure you want to delete this service note? This cannot be undone." confirmLabel="Delete Note" cancelLabel="Cancel" />
      <ConfirmActionDialog isOpen={p.deletingServiceInfoId !== null} onClose={() => p.setDeletingServiceInfoId(null)} onConfirm={p.handleDeleteServiceInfoConfirm} title="Delete Service Information" description="Are you sure you want to delete this service information entry? Citizens will no longer see its Citizen's Charter overview and 'Who May Avail' criteria on the portal." confirmLabel="Delete Service Info" cancelLabel="Cancel" />

      {p.toast && <ToastNotification toast={p.toast} onClose={() => p.setToast(null)} />}
    </div>
  );
}

export default function ServicesPage() {
  return (
    <Suspense
      fallback={
        <div className="p-12 text-center text-slate-400 flex items-center justify-center gap-2">
          <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
          <span>Loading Services...</span>
        </div>
      }
    >
      <ServicesPageContent />
    </Suspense>
  );
}
