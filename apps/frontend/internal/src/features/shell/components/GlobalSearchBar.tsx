import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  COLORS,
  Icon as Lucide,
  RADIUS,
  SHADOWS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
} from '@edge/ui';
import { ApplicationActivityDto, applicationService } from '@edge/api';
import { useAuthContext } from '../../auth/context/AuthContext';
import { usePermissions } from '../context/PermissionContext';
import { getAuthorizedNavigationLinks, useRole } from '../context/RoleContext';
import { openQueueApplication } from '../../queue/data/internalApplicationNavigationHelper';
import {
  GlobalSearchItem,
  applyGlobalSearchSubTab,
  buildAuthorizedSearchCatalog,
  filterSearchSuggestions,
} from '../utils/globalSearchRegistry';

interface GlobalSearchBarProps {
  onNavigate?: (screen: string) => void;
  isMobile?: boolean;
  mobileExpanded?: boolean;
  onMobileExpandedChange?: (expanded: boolean) => void;
}

type CombinedResult =
  | { kind: 'page'; item: GlobalSearchItem }
  | { kind: 'application'; app: ApplicationActivityDto };

function formatApplicationStatusChip(rawStatus: string): { label: string; bg: string; text: string } {
  const s = rawStatus.trim().toLowerCase();
  if (s === 'foraccountant') return { label: 'For OP', bg: '#EEF2FF', text: '#4338CA' };
  if (s === 'returnedforop') return { label: 'Returned for OP', bg: '#F5F3FF', text: '#6D28D9' };
  if (s === 'returnedforevaluation') return { label: 'Returned for Evaluation', bg: '#FEF3C7', text: '#B45309' };
  if (s === 'pendingpayment') return { label: 'For Payment', bg: '#ECFDF5', text: '#047857' };
  if (s === 'forissuance') return { label: 'For Issuance', bg: '#ECFEFF', text: '#0E7490' };
  if (s === 'completed' || s === 'approved') return { label: 'Complete', bg: '#DCFCE7', text: '#166534' };
  if (s === 'evaluating') return { label: 'Evaluating', bg: '#FEF3C7', text: '#B45309' };
  if (s === 'returned') return { label: 'Returned to Client', bg: '#FEE2E2', text: '#B91C1C' };
  if (s === 'submitted') return { label: 'Submitted', bg: '#EFF6FF', text: '#1D4ED8' };
  return { label: rawStatus || 'Pending', bg: '#F1F5F9', text: '#475569' };
}

export function GlobalSearchBar({
  onNavigate,
  isMobile = false,
  mobileExpanded = false,
  onMobileExpandedChange,
}: GlobalSearchBarProps): React.ReactElement | null {
  const { width: windowWidth } = useWindowDimensions();
  const { colors, isDark } = useTheme();
  const { user } = useAuthContext();
  const { currentRole } = useRole();
  const {
    isSuperAdmin,
    isAdmin,
    canVerifyCashier,
    hasPermission,
    hasAnyPermission,
  } = usePermissions();
  const userPermissions = user?.permissions ?? null;

  const [isOpen, setIsOpen] = useState(mobileExpanded);
  const [isFocused, setIsFocused] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [matchingApps, setMatchingApps] = useState<ApplicationActivityDto[]>([]);
  const [isSearchingApps, setIsSearchingApps] = useState(false);
  const inputRef = useRef<TextInput>(null);
  const latestSearchSeqRef = useRef(0);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressBlurCloseRef = useRef(false);

  const catalog = useMemo(() => {
    const authorizedLinks = getAuthorizedNavigationLinks({
      currentRole,
      isSuperAdmin,
      isAdmin,
      userPermissions,
      hasAnyPermission,
    });
    return buildAuthorizedSearchCatalog({
      authorizedLinks,
      currentRole,
      isSuperAdmin,
      isAdmin,
      userPermissions,
      canVerifyCashier,
      hasPermission,
      hasAnyPermission,
    });
  }, [
    currentRole,
    isSuperAdmin,
    isAdmin,
    userPermissions,
    canVerifyCashier,
    hasPermission,
    hasAnyPermission,
  ]);

  const canSearchApplications = useMemo(
    () => catalog.some((item) => item.screen === 'Activities'),
    [catalog]
  );

  const pageSuggestions = useMemo(
    () => filterSearchSuggestions(catalog, query, 8),
    [catalog, query]
  );

  const combinedResults = useMemo<CombinedResult[]>(() => {
    const combined: CombinedResult[] = pageSuggestions.map((item) => ({
      kind: 'page',
      item,
    }));
    for (const app of matchingApps) {
      combined.push({ kind: 'application', app });
    }
    return combined;
  }, [pageSuggestions, matchingApps]);

  const clearPendingBlurTimer = useCallback(() => {
    if (blurTimerRef.current !== null) {
      clearTimeout(blurTimerRef.current);
      blurTimerRef.current = null;
    }
  }, []);

  const closeSearch = useCallback(
    (clearQueryText = false) => {
      clearPendingBlurTimer();
      setIsOpen(false);
      setIsFocused(false);
      setHighlightedIndex(0);
      if (clearQueryText) {
        setQuery('');
        setMatchingApps([]);
        setIsSearchingApps(false);
      }
      inputRef.current?.blur();
      if (isMobile && onMobileExpandedChange !== undefined) {
        onMobileExpandedChange(false);
      }
    },
    [clearPendingBlurTimer, isMobile, onMobileExpandedChange]
  );

  const openSearch = useCallback(() => {
    clearPendingBlurTimer();
    if (isMobile && !mobileExpanded && onMobileExpandedChange !== undefined) {
      onMobileExpandedChange(true);
    }
    setIsOpen(true);
    setHighlightedIndex(0);
    setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
  }, [clearPendingBlurTimer, isMobile, mobileExpanded, onMobileExpandedChange]);

  // Sync open state & focus when expanded on mobile
  useEffect(() => {
    if (isMobile && mobileExpanded) {
      setIsOpen(true);
      const t = setTimeout(() => {
        inputRef.current?.focus();
      }, 30);
      return () => {
        clearTimeout(t);
      };
    }
    return undefined;
  }, [isMobile, mobileExpanded]);

  useEffect(() => {
    return () => {
      clearPendingBlurTimer();
    };
  }, [clearPendingBlurTimer]);

  const handleSelectPageItem = useCallback(
    (item: GlobalSearchItem) => {
      applyGlobalSearchSubTab(item.subTabTarget);
      closeSearch(true);
      if (onNavigate !== undefined) {
        onNavigate(item.screen);
      }
    },
    [closeSearch, onNavigate]
  );

  const handleSelectApplication = useCallback(
    (app: ApplicationActivityDto) => {
      openQueueApplication(app.id);
      closeSearch(true);
      if (onNavigate !== undefined) {
        onNavigate('Activities');
      }
    },
    [closeSearch, onNavigate]
  );

  const handleActivateIndex = useCallback(
    (idx: number) => {
      const target = combinedResults[idx];
      if (target === undefined) return;
      if (target.kind === 'page') {
        handleSelectPageItem(target.item);
      } else {
        handleSelectApplication(target.app);
      }
    },
    [combinedResults, handleSelectPageItem, handleSelectApplication]
  );

  // Debounced role-scoped live application search when query >= 2 chars
  useEffect(() => {
    if (!isOpen || !canSearchApplications) {
      setMatchingApps([]);
      setIsSearchingApps(false);
      return;
    }

    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setMatchingApps([]);
      setIsSearchingApps(false);
      return;
    }

    const seq = latestSearchSeqRef.current + 1;
    latestSearchSeqRef.current = seq;
    setIsSearchingApps(true);

    const timer = setTimeout(() => {
      void (async () => {
        const [paged, err] = await applicationService.getActivities({
          searchTerm: trimmed,
          pageNumber: 1,
          pageSize: 6,
          tenantId: user?.tenantId,
          role: currentRole,
        });
        if (latestSearchSeqRef.current !== seq) return;
        setIsSearchingApps(false);
        if (err === null && paged !== null && Array.isArray(paged.items)) {
          setMatchingApps(paged.items);
        } else {
          setMatchingApps([]);
        }
      })();
    }, 280);

    return () => {
      clearTimeout(timer);
    };
  }, [isOpen, canSearchApplications, query, user?.tenantId, currentRole]);

  // Keep highlight index within bounds when suggestions change
  useEffect(() => {
    setHighlightedIndex((prev) => {
      if (combinedResults.length === 0) return 0;
      return prev >= combinedResults.length ? 0 : prev;
    });
  }, [combinedResults.length]);

  // Web outside-click & focus-leave dismissal (prevents onBlur race with suggestion clicks/scrolling)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    if (!isOpen && !mobileExpanded) return;

    const handleOutsideEvent = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.closest('#edge-global-search-root') !== null) {
        return;
      }
      closeSearch(false);
    };

    document.addEventListener('mousedown', handleOutsideEvent);
    document.addEventListener('focusin', handleOutsideEvent);
    return () => {
      document.removeEventListener('mousedown', handleOutsideEvent);
      document.removeEventListener('focusin', handleOutsideEvent);
    };
  }, [isOpen, mobileExpanded, closeSearch]);

  // Web keyboard shortcuts: Ctrl+K / Cmd+K focuses inline search; ArrowUp/Down/Enter/Escape navigate dropdown
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const isModifierK = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
      if (isModifierK) {
        event.preventDefault();
        if (isOpen) {
          closeSearch(false);
        } else {
          openSearch();
        }
        return;
      }

      if (!isOpen) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        closeSearch(false);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setHighlightedIndex((prev) =>
          combinedResults.length > 0 ? (prev + 1) % combinedResults.length : 0
        );
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setHighlightedIndex((prev) =>
          combinedResults.length > 0
            ? (prev - 1 + combinedResults.length) % combinedResults.length
            : 0
        );
      } else if (event.key === 'Enter' && combinedResults.length > 0) {
        event.preventDefault();
        handleActivateIndex(highlightedIndex);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, closeSearch, openSearch, combinedResults.length, highlightedIndex, handleActivateIndex]);

  if (onNavigate === undefined) return null;

  // Collapsed mobile button (expands inline inside Header without any Modal)
  if (isMobile && !mobileExpanded) {
    return (
      <Pressable
        onPress={openSearch}
        style={styles.mobileTriggerBtn}
        accessibilityLabel="Open search"
      >
        <Lucide name="search" size={16} color="#FFFFFF" />
      </Pressable>
    );
  }

  const panelBg = isDark ? colors.neutral[900] : COLORS.neutral.white;
  const panelBorder = isDark ? colors.neutral[700] : colors.border;
  const rowHoverBg = isDark ? colors.neutral[800] : '#EFF6FF';
  const mutedText = isDark ? colors.neutral[400] : colors.neutral[500];
  const trimmedQuery = query.trim();

  const inlineInputWidth = windowWidth >= 1100 ? 270 : 210;
  const desktopDropdownWidth = Math.min(400, Math.max(260, windowWidth - 32));

  const handleInputFocus = () => {
    clearPendingBlurTimer();
    setIsFocused(true);
    setIsOpen(true);
  };

  const handleInputBlur = () => {
    setIsFocused(false);
    // On web, outside-click & focusin listeners manage closing so clicks/scrolling inside dropdown never cancel.
    if (Platform.OS !== 'web') {
      clearPendingBlurTimer();
      blurTimerRef.current = setTimeout(() => {
        if (!suppressBlurCloseRef.current) {
          setIsOpen(false);
          if (isMobile && onMobileExpandedChange !== undefined) {
            onMobileExpandedChange(false);
          }
        }
        suppressBlurCloseRef.current = false;
      }, 160);
    }
  };

  const handleRowPressIn = () => {
    if (Platform.OS !== 'web') {
      suppressBlurCloseRef.current = true;
      clearPendingBlurTimer();
    }
  };

  const renderSuggestionsDropdown = () => {
    if (!isOpen) return null;

    return (
      <View
        style={[
          styles.dropdownPanel,
          isMobile ? styles.dropdownPanelMobile : { width: desktopDropdownWidth, right: 0 },
          SHADOWS.modal,
          { backgroundColor: panelBg, borderColor: panelBorder },
        ]}
      >
        <ScrollView
          style={styles.resultsScroll}
          contentContainerStyle={styles.resultsContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Section 1: Authorized Pages & Sub-Tabs */}
          {pageSuggestions.length > 0 && (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: mutedText }]}>
                {trimmedQuery.length === 0
                  ? `Quick Links (${currentRole})`
                  : 'Pages & Sections'}
              </Text>
              {pageSuggestions.map((item, index) => {
                const isActive = highlightedIndex === index;
                return (
                  <Pressable
                    key={item.id}
                    onPressIn={handleRowPressIn}
                    onPress={() => handleSelectPageItem(item)}
                    onHoverIn={() => setHighlightedIndex(index)}
                    style={[
                      styles.resultRow,
                      isActive && { backgroundColor: rowHoverBg },
                    ]}
                  >
                    <View
                      style={[
                        styles.resultIconWrap,
                        {
                          backgroundColor: isActive
                            ? (isDark ? colors.brand[900] : '#DBEAFE')
                            : (isDark ? colors.neutral[800] : colors.neutral[100]),
                        },
                      ]}
                    >
                      <Lucide
                        name={item.icon}
                        size={15}
                        color={
                          isActive
                            ? colors.brand.primary
                            : (isDark ? colors.neutral[300] : colors.neutral[600])
                        }
                      />
                    </View>
                    <View style={styles.resultTextWrap}>
                      <Text
                        style={[styles.resultTitle, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {item.title}
                      </Text>
                      <Text
                        style={[styles.resultSubtitle, { color: mutedText }]}
                        numberOfLines={1}
                      >
                        {item.subtitle}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.groupChip,
                        { backgroundColor: isDark ? colors.neutral[800] : colors.neutral[100] },
                      ]}
                    >
                      <Text style={[styles.groupChipText, { color: mutedText }]}>
                        {item.group}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}

          {/* Section 2: Matching Applications (Live Role-Scoped Search) */}
          {canSearchApplications && trimmedQuery.length >= 2 && (
            <View style={styles.section}>
              <View style={styles.sectionHeaderRow}>
                <Text style={[styles.sectionTitle, { color: mutedText }]}>
                  Matching Applications
                </Text>
                {isSearchingApps && (
                  <ActivityIndicator size="small" color={colors.brand.primary} />
                )}
              </View>

              {!isSearchingApps && matchingApps.length === 0 ? (
                <Text style={[styles.noAppsText, { color: mutedText }]}>
                  No applications matched &quot;{trimmedQuery}&quot;.
                </Text>
              ) : (
                matchingApps.map((app, appIdx) => {
                  const flatIndex = pageSuggestions.length + appIdx;
                  const isActive = highlightedIndex === flatIndex;
                  const chip = formatApplicationStatusChip(app.status);
                  const refLabel =
                    app.referenceNumber ||
                    app.applicationNumber ||
                    app.id.slice(0, 8).toUpperCase();

                  return (
                    <Pressable
                      key={app.id}
                      onPressIn={handleRowPressIn}
                      onPress={() => handleSelectApplication(app)}
                      onHoverIn={() => setHighlightedIndex(flatIndex)}
                      style={[
                        styles.resultRow,
                        isActive && { backgroundColor: rowHoverBg },
                      ]}
                    >
                      <View
                        style={[
                          styles.resultIconWrap,
                          {
                            backgroundColor: isDark
                              ? 'rgba(16, 185, 129, 0.16)'
                              : '#ECFDF5',
                          },
                        ]}
                      >
                        <Lucide
                          name="file-text"
                          size={15}
                          color={isDark ? '#34D399' : '#059669'}
                        />
                      </View>
                      <View style={styles.resultTextWrap}>
                        <Text
                          style={[styles.resultTitle, { color: colors.text }]}
                          numberOfLines={1}
                        >
                          {app.applicantName || 'Applicant'}
                        </Text>
                        <Text
                          style={[styles.resultSubtitle, { color: mutedText }]}
                          numberOfLines={1}
                        >
                          {refLabel} • {app.serviceName}
                          {app.officialReceiptNumber ? ` • OR #${app.officialReceiptNumber}` : ''}
                        </Text>
                      </View>
                      <View style={[styles.statusChip, { backgroundColor: chip.bg }]}>
                        <Text style={[styles.statusChipText, { color: chip.text }]}>
                          {chip.label}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })
              )}
            </View>
          )}

          {/* Empty state when nothing matched */}
          {combinedResults.length === 0 && !isSearchingApps && trimmedQuery.length > 0 && (
            <View style={styles.emptyWrap}>
              <Lucide name="search" size={22} color={mutedText} />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                No results found
              </Text>
              <Text style={[styles.emptySubtitle, { color: mutedText }]}>
                Only pages and records available to your role ({currentRole}) are shown.
              </Text>
            </View>
          )}
        </ScrollView>
      </View>
    );
  };

  // Expanded inline mobile header bar (no Modal)
  if (isMobile && mobileExpanded) {
    return (
      <View nativeID="edge-global-search-root" style={styles.mobileExpandedBar}>
        <View style={styles.mobileInlineInputWrap}>
          <Lucide name="search" size={15} color="rgba(255, 255, 255, 0.78)" />
          <TextInput
            ref={inputRef}
            value={query}
            onChangeText={(val) => {
              setQuery(val);
              setIsOpen(true);
              setHighlightedIndex(0);
            }}
            onFocus={handleInputFocus}
            onBlur={handleInputBlur}
            onPressIn={() => setIsOpen(true)}
            placeholder={
              canSearchApplications
                ? 'Search pages, applications...'
                : 'Search pages, settings...'
            }
            placeholderTextColor="rgba(255, 255, 255, 0.48)"
            style={styles.inlineTextInput}
            autoFocus
            returnKeyType="search"
            onSubmitEditing={() => {
              if (combinedResults.length > 0) {
                handleActivateIndex(highlightedIndex);
              }
            }}
          />
          {query.length > 0 && (
            <Pressable
              onPressIn={handleRowPressIn}
              onPress={() => {
                setQuery('');
                setMatchingApps([]);
                setHighlightedIndex(0);
                setIsOpen(true);
                inputRef.current?.focus();
              }}
              style={styles.clearBtn}
              accessibilityLabel="Clear search"
            >
              <Lucide name="x" size={14} color="rgba(255, 255, 255, 0.72)" />
            </Pressable>
          )}
        </View>
        <Pressable
          onPress={() => closeSearch(true)}
          style={styles.mobileCloseBtn}
          accessibilityLabel="Close search"
        >
          <Text style={styles.mobileCloseText}>Cancel</Text>
        </Pressable>

        {renderSuggestionsDropdown()}
      </View>
    );
  }

  // Desktop / Tablet inline search field + anchored suggestions dropdown (no Modal)
  return (
    <View nativeID="edge-global-search-root" style={styles.anchorContainer}>
      <Pressable
        focusable={false}
        onPress={() => {
          setIsOpen(true);
          inputRef.current?.focus();
        }}
        style={[
          styles.inlineInputWrap,
          { width: inlineInputWidth },
          (isFocused || isOpen) && styles.inlineInputWrapFocused,
        ]}
      >
        <Lucide
          name="search"
          size={14}
          color={isFocused || isOpen ? '#FFFFFF' : 'rgba(255, 255, 255, 0.68)'}
        />
        <TextInput
          ref={inputRef}
          value={query}
          onChangeText={(val) => {
            setQuery(val);
            setIsOpen(true);
            setHighlightedIndex(0);
          }}
          onFocus={handleInputFocus}
          onBlur={handleInputBlur}
          onPressIn={() => setIsOpen(true)}
          placeholder={
            canSearchApplications
              ? 'Search pages, forms, applications...'
              : 'Search pages, settings...'
          }
          placeholderTextColor="rgba(255, 255, 255, 0.48)"
          style={styles.inlineTextInput}
          returnKeyType="search"
          accessibilityLabel="Search pages and applications"
          onSubmitEditing={() => {
            if (combinedResults.length > 0) {
              handleActivateIndex(highlightedIndex);
            }
          }}
        />
        {query.length > 0 ? (
          <Pressable
            onPressIn={handleRowPressIn}
            onPress={() => {
              setQuery('');
              setMatchingApps([]);
              setHighlightedIndex(0);
              setIsOpen(true);
              inputRef.current?.focus();
            }}
            style={styles.clearBtn}
            accessibilityLabel="Clear search"
          >
            <Lucide name="x" size={13} color="rgba(255, 255, 255, 0.72)" />
          </Pressable>
        ) : (
          Platform.OS === 'web' &&
          !isFocused &&
          !isOpen && (
            <View style={styles.shortcutBadge}>
              <Text style={styles.shortcutBadgeText}>Ctrl K</Text>
            </View>
          )
        )}
      </Pressable>

      {renderSuggestionsDropdown()}
    </View>
  );
}

const styles = StyleSheet.create({
  anchorContainer: {
    position: 'relative',
    zIndex: 1000,
    overflow: 'visible',
  },
  inlineInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 34,
    paddingHorizontal: 11,
    borderRadius: RADIUS.input,
    backgroundColor: 'rgba(255, 255, 255, 0.13)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  inlineInputWrapFocused: {
    backgroundColor: 'rgba(255, 255, 255, 0.20)',
    borderColor: 'rgba(255, 255, 255, 0.55)',
  },
  inlineTextInput: {
    flex: 1,
    minWidth: 0,
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: TYPOGRAPHY.weights.medium,
    color: '#FFFFFF',
    backgroundColor: 'transparent',
    borderWidth: 0,
    paddingVertical: 0,
    ...Platform.select({
      web: {
        outlineWidth: 0,
        outlineColor: 'transparent',
      },
    }),
  },
  shortcutBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  shortcutBadgeText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: 'rgba(255, 255, 255, 0.78)',
  },
  mobileTriggerBtn: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mobileExpandedBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#0F2C59',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING[12],
    gap: 8,
    zIndex: 260,
    overflow: 'visible',
  },
  mobileInlineInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: RADIUS.input,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.45)',
  },
  mobileCloseBtn: {
    paddingHorizontal: 6,
    paddingVertical: 6,
  },
  mobileCloseText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    fontWeight: TYPOGRAPHY.weights.semibold,
    color: 'rgba(255, 255, 255, 0.9)',
  },
  clearBtn: {
    padding: 3,
  },
  dropdownPanel: {
    position: 'absolute',
    top: '100%',
    marginTop: 6,
    borderRadius: RADIUS.dialog,
    borderWidth: 1,
    overflow: 'hidden',
    zIndex: 1000,
    elevation: 16,
  },
  dropdownPanelMobile: {
    left: 8,
    right: 8,
  },
  resultsScroll: {
    maxHeight: 380,
  },
  resultsContent: {
    paddingVertical: SPACING[8],
    paddingHorizontal: SPACING[8],
    gap: SPACING[8],
  },
  section: {
    gap: 2,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING[8],
    paddingVertical: 4,
  },
  sectionTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weights.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    paddingHorizontal: SPACING[8],
    paddingVertical: 4,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: SPACING[10],
    paddingVertical: 9,
    borderRadius: RADIUS.sm,
    ...Platform.select({
      web: {
        cursor: 'pointer',
      },
    }),
  },
  resultIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  resultTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  resultTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  resultSubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 11.5,
    marginTop: 1,
  },
  groupChip: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
  },
  groupChipText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: TYPOGRAPHY.weights.semibold,
  },
  statusChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusChipText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 10.5,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  noAppsText: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12.5,
    paddingHorizontal: SPACING[10],
    paddingVertical: 8,
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING[20],
    paddingHorizontal: SPACING[16],
    gap: 6,
  },
  emptyTitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 13.5,
    fontWeight: TYPOGRAPHY.weights.bold,
  },
  emptySubtitle: {
    fontFamily: TYPOGRAPHY.fonts.primary,
    fontSize: 12,
    textAlign: 'center',
  },
});
