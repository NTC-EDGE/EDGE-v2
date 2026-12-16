import { View, Text, TouchableOpacity } from "react-native";
import { Icon } from "@edge/ui";
import { ServicesState } from "../hooks/useServices";
import { CPEAccreditationWizard } from "../accreditation/customer-premises";
import { ExamFilingWizard } from "../exams/radio-operator";
import { GeneralServiceWizard } from "../shared/GeneralServiceWizard";
import { ServiceDetails } from "./ServiceDetails";
import { ServiceList } from "./ServiceList";
import { styles } from "../Services.styles";

interface DetailsColumnProps {
  servicesState: ServicesState;
}

function EmptyPlaceholder({ title, description }: { title: string; description: string }) {
  return (
    <View style={styles.emptyPlaceholder}>
      <View style={[styles.placeholderIllustration, { backgroundColor: "#EFF6FF", borderWidth: 2, borderColor: "rgba(15, 44, 89, 0.1)" }]}>
        <Icon name="globe" size={42} color="#0F2C59" />
        <View style={{ position: "absolute", bottom: -2, right: -2, backgroundColor: "#D97706", borderRadius: 12, padding: 4 }}>
          <Icon
            name="mouse-pointer"
            size={14}
            color="#FFFFFF"
          />
        </View>
      </View>
      <Text style={[styles.placeholderTitleText, { color: "#0F2C59" }]}>{title}</Text>
      <Text style={styles.placeholderSubtitleText}>{description}</Text>
    </View>
  );
}

export function DetailsColumn({ servicesState }: DetailsColumnProps) {
  const {
    activeWizardService,
    setActiveWizardService,
    setSelectedService,
    resetWizardState,
    navigation,
    isDetailsExpanded,
    setIsDetailsExpanded,
    wizardStep,
    setWizardStep,
    selectedRegionId,
    setSelectedRegionId,
    selectedOfficeId,
    setSelectedOfficeId,
    selectedScheduleId,
    setSelectedScheduleId,
    appMode,
    setAppMode,
    bulkMethod,
    setBulkMethod,
    isFileUploaded,
    setIsFileUploaded,
    uploadedFileName,
    setUploadedFileName,
    applicants,
    setApplicants,
    currentApplicantIndex,
    setCurrentApplicantIndex,
    examWizardStep,
    setExamWizardStep,
    examApplicants,
    setExamApplicants,
    currentExamApplicantIndex,
    setCurrentExamApplicantIndex,
    isBulkSubmitOpen,
    setIsBulkSubmitOpen,
    selectedService,
    generalApplicants,
    setGeneralApplicants,
    currentGeneralApplicantIndex,
    setCurrentGeneralApplicantIndex,
    isMobile,
    width,
    activeCategory,
    selectedCategoryId,
    handleBackToServices,
    handleBackToCategories,
    handleClearSearch,
    searchQuery,
    searchResults,
    confirmSwitchService,
    autoSaveStatus,
    lastAutoSavedAt,
    restoredFromAutoSave,
    dismissRestoredNotice,
    discardAutoSavedDraft,
  } = servicesState;

  const isWizardActive = activeWizardService !== null;

  const handleClose = () => {
    if (isWizardActive) {
      confirmSwitchService(() => {
        setActiveWizardService(null);
        setIsDetailsExpanded(false);
        resetWizardState();
      });
    } else {
      setActiveWizardService(null);
      setIsDetailsExpanded(false);
      resetWizardState();
    }
  };

  const handleSuccess = () => {
    servicesState.removeActiveDraftOnSubmit();
    setActiveWizardService(null);
    setIsDetailsExpanded(false);
    setSelectedService(null);
    resetWizardState();
    navigation.navigate("MyApplications");
  };

  const handleApplyMore = () => {
    servicesState.removeActiveDraftOnSubmit();
    setActiveWizardService(null);
    setIsDetailsExpanded(false);
    setSelectedService(null);
    resetWizardState();
  };

  return (
    <View
      style={[
        styles.detailsColumn,
        (isMobile || (isWizardActive && width < 1024)) &&
          styles.mobileDetailsColumn,
      ]}
    >
      <View style={{ flex: 1 }}>
        {activeWizardService !== null && (restoredFromAutoSave || autoSaveStatus !== "idle") && (() => {
          const isOffline = autoSaveStatus === "offline-saved";
          const formattedTime =
            lastAutoSavedAt !== null
              ? (() => {
                  const dt = new Date(lastAutoSavedAt);
                  return Number.isNaN(dt.getTime())
                    ? ""
                    : dt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
                })()
              : "";
          const statusLabel = isOffline
            ? `Offline — saved on this device${formattedTime ? ` (${formattedTime})` : ""}`
            : autoSaveStatus === "saving"
              ? "Syncing draft..."
              : restoredFromAutoSave
                ? `Restored unfinished application${formattedTime ? ` (${formattedTime})` : ""}`
                : autoSaveStatus === "saved-synced"
                  ? `Draft auto-saved${formattedTime ? ` · ${formattedTime}` : ""}`
                  : `Saved on this device${formattedTime ? ` · ${formattedTime}` : ""}`;

          return (
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                paddingHorizontal: 14,
                paddingVertical: 8,
                backgroundColor: isOffline ? "#FFFBEB" : restoredFromAutoSave ? "#EFF6FF" : "#F8FAFC",
                borderBottomWidth: 1,
                borderBottomColor: isOffline ? "#FDE68A" : restoredFromAutoSave ? "#BFDBFE" : "#E2E8F0",
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 }}>
                <Icon
                  name={isOffline ? "wifi-off" : restoredFromAutoSave ? "rotate-ccw" : "check-circle"}
                  size={14}
                  color={isOffline ? "#B45309" : restoredFromAutoSave ? "#1D4ED8" : "#059669"}
                />
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: "600",
                    color: isOffline ? "#92400E" : restoredFromAutoSave ? "#1E3A8A" : "#334155",
                  }}
                >
                  {statusLabel}
                </Text>
              </View>

              {restoredFromAutoSave && (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <TouchableOpacity onPress={discardAutoSavedDraft} activeOpacity={0.7}>
                    <Text style={{ fontSize: 12, fontWeight: "700", color: "#DC2626" }}>
                      Start Fresh
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={dismissRestoredNotice} activeOpacity={0.7}>
                    <Icon name="x" size={14} color="#64748B" />
                  </TouchableOpacity>
                </View>
              )}
            </View>
          );
        })()}

        {activeWizardService === "cpe-accreditation" ? (
          <CPEAccreditationWizard
            onClose={handleClose}
            onSuccess={handleSuccess}
            isDetailsExpanded={isDetailsExpanded}
            onToggleExpand={() => setIsDetailsExpanded((prev) => !prev)}
            step={wizardStep}
            setStep={setWizardStep}
            selectedRegionId={selectedRegionId}
            setSelectedRegionId={setSelectedRegionId}
            selectedOfficeId={selectedOfficeId}
            setSelectedOfficeId={setSelectedOfficeId}
            appMode={appMode}
            setAppMode={setAppMode}
            bulkMethod={bulkMethod}
            setBulkMethod={setBulkMethod}
            isFileUploaded={isFileUploaded}
            setIsFileUploaded={setIsFileUploaded}
            uploadedFileName={uploadedFileName}
            setUploadedFileName={setUploadedFileName}
            applicants={applicants}
            setApplicants={setApplicants}
            currentApplicantIndex={currentApplicantIndex}
            setCurrentApplicantIndex={setCurrentApplicantIndex}
            serviceId={selectedService?.id}
            onSaveDraft={servicesState.saveActiveAsDraft}
            isSavingDraft={servicesState.isSavingDraft}
          />
        ) : activeWizardService === "radio-operator-exam" ? (
          <ExamFilingWizard
            onClose={handleClose}
            onSuccess={handleSuccess}
            isDetailsExpanded={isDetailsExpanded}
            onToggleExpand={() => setIsDetailsExpanded((prev) => !prev)}
            step={examWizardStep}
            setStep={setExamWizardStep}
            selectedRegionId={selectedRegionId}
            setSelectedRegionId={setSelectedRegionId}
            selectedOfficeId={selectedOfficeId}
            setSelectedOfficeId={setSelectedOfficeId}
            appMode={appMode}
            setAppMode={setAppMode}
            bulkMethod={bulkMethod}
            setBulkMethod={setBulkMethod}
            isFileUploaded={isFileUploaded}
            setIsFileUploaded={setIsFileUploaded}
            uploadedFileName={uploadedFileName}
            setUploadedFileName={setUploadedFileName}
            applicants={examApplicants}
            setApplicants={setExamApplicants}
            currentApplicantIndex={currentExamApplicantIndex}
            setCurrentApplicantIndex={setCurrentExamApplicantIndex}
            isBulkSubmitOpen={isBulkSubmitOpen}
            setIsBulkSubmitOpen={setIsBulkSubmitOpen}
            serviceId={selectedService?.id}
            serviceName={selectedService?.title}
            onSaveDraft={servicesState.saveActiveAsDraft}
            isSavingDraft={servicesState.isSavingDraft}
          />
        ) : activeWizardService === "general-service" &&
          selectedService !== null ? (
          <GeneralServiceWizard
            service={selectedService}
            onClose={handleClose}
            onSuccess={handleSuccess}
            onApplyMore={handleApplyMore}
            isDetailsExpanded={isDetailsExpanded}
            onToggleExpand={() => setIsDetailsExpanded((prev) => !prev)}
            step={wizardStep}
            setStep={setWizardStep}
            selectedRegionId={selectedRegionId}
            setSelectedRegionId={setSelectedRegionId}
            selectedOfficeId={selectedOfficeId}
            setSelectedOfficeId={setSelectedOfficeId}
            selectedScheduleId={selectedScheduleId}
            setSelectedScheduleId={setSelectedScheduleId}
            appMode={appMode}
            setAppMode={setAppMode}
            applicants={generalApplicants}
            setApplicants={setGeneralApplicants}
            currentApplicantIndex={currentGeneralApplicantIndex}
            setCurrentApplicantIndex={setCurrentGeneralApplicantIndex}
            triggerOpenApplicant={servicesState.triggerOpenApplicant}
            triggerBulkSubmit={servicesState.triggerBulkSubmit}
            onSaveDraft={servicesState.saveActiveAsDraft}
            isSavingDraft={servicesState.isSavingDraft}
            existingDraftId={servicesState.activeDraftId}
          />
        ) : selectedService !== null ? (
          <ServiceDetails
            selectedService={selectedService}
            onBackToServices={handleBackToServices}
            onApplyPress={() => {
              if (servicesState.isSubmissionRestricted) {
                servicesState.setRequestAccessModalVisible(true);
                return;
              }
              setActiveWizardService("general-service");
            }}
            onRequestAccessPress={() => {
              servicesState.setRequestAccessModalVisible(true);
            }}
            isSubmissionRestricted={servicesState.isSubmissionRestricted}
            isMobile={isMobile}
          />
        ) : searchQuery.trim() !== "" ? (
          <ServiceList
            searchQuery={searchQuery}
            activeCategory={null}
            searchResults={searchResults}
            onServiceSelect={(service) => {
              confirmSwitchService(() => {
                setSelectedService(service);
              });
            }}
            onBack={() => confirmSwitchService(handleClearSearch)}
            isMobile={isMobile}
            isWizardActive={activeWizardService !== null}
          />
        ) : activeCategory !== null ? (
          <ServiceList
            searchQuery=""
            activeCategory={activeCategory}
            searchResults={null}
            onServiceSelect={(service) => {
              confirmSwitchService(() => {
                setSelectedService(service);
              });
            }}
            onBack={() => confirmSwitchService(handleBackToCategories)}
            isMobile={isMobile}
            isWizardActive={activeWizardService !== null}
          />
        ) : isMobile && selectedCategoryId !== null ? (
          <View style={{ flex: 1, padding: 20 }}>
            <TouchableOpacity
              onPress={() => confirmSwitchService(handleBackToCategories)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                alignSelf: "flex-start",
                paddingVertical: 8,
                paddingHorizontal: 12,
                backgroundColor: "#EFF6FF",
                borderRadius: 8,
                marginBottom: 20,
              }}
              activeOpacity={0.7}
            >
              <Icon name="arrow-left" size={18} color="#1D4ED8" style={{ marginRight: 6 }} />
              <Text style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 14, fontWeight: "600", color: "#1D4ED8" }}>
                Back to Categories
              </Text>
            </TouchableOpacity>
            <View style={{ flex: 1, justifyContent: "center", alignItems: "center", paddingVertical: 40 }}>
              <Text style={{ fontFamily: "Inter, system-ui, sans-serif", fontSize: 14, color: "#64748B", fontWeight: "500" }}>
                Loading category services...
              </Text>
            </View>
          </View>
        ) : (
          !isMobile && (
            <EmptyPlaceholder
              title="Select a category"
              description="Choose a category from the left navigation panel to view and apply for NTC services."
            />
          )
        )}
      </View>

      {!isMobile && selectedService === null && activeWizardService === null && (
        <TouchableOpacity style={styles.helpButton}>
          <Text style={styles.helpButtonText}>Help Center</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}
