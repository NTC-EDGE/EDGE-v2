import React, { useRef, useState } from 'react';
import { View, Text, Pressable, Platform } from 'react-native';
import {
  COLORS,
  SHADOWS,
  Icon as Lucide,
  ActionPopoverMenu,
  ActionPopoverAnchorRect,
  measureViewAnchor,
} from '@edge/ui';
import { usePermissions } from '../../shell/context/PermissionContext';
import { useAuthContext } from '../../auth/context/AuthContext';
import { Employee } from '../types/employeeTypes';
import { employeeCardStyles as styles } from '../styles/employeeCardStyles';

interface EmployeeCardProps {
  employee: Employee;
  onView: (employee: Employee) => void;
  onEdit: (employee: Employee) => void;
  onReassignFieldOffice?: (employee: Employee) => void;
  onChangeEmail?: (employee: Employee) => void;
  onChangePassword?: (employee: Employee) => void;
  onDelete: (employee: Employee) => void;
}

export function EmployeeCard({
  employee,
  onView,
  onEdit,
  onReassignFieldOffice,
  onChangeEmail,
  onChangePassword,
  onDelete,
}: EmployeeCardProps) {
  const [isHovered, setIsHovered] = useState(false);
  const [showPopover, setShowPopover] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<ActionPopoverAnchorRect | null>(null);
  const menuBtnRef = useRef<View | null>(null);
  const { hasPermission, isSuperAdmin, isAdmin } = usePermissions();
  const { user: currentUser } = useAuthContext();

  const isSelf =
    currentUser !== null &&
    currentUser !== undefined &&
    (employee.id === currentUser.id ||
      employee.email.toLowerCase() === (currentUser.email ?? '').toLowerCase());

  const handleTogglePopover = () => {
    if (showPopover) {
      setShowPopover(false);
      setMenuAnchor(null);
      return;
    }
    measureViewAnchor(menuBtnRef, (rect) => {
      setMenuAnchor(rect);
      setShowPopover(true);
    });
  };

  const canEdit = isSuperAdmin || isAdmin || hasPermission('tenants.members_manage') || hasPermission('users.update');
  const canDelete = isSuperAdmin || isAdmin || hasPermission('tenants.members_manage') || hasPermission('users.delete');

  const getInitials = (first: string, last: string): string => {
    const f = first.trim().length > 0 ? first.trim().charAt(0) : '';
    const l = last.trim().length > 0 ? last.trim().charAt(0) : '';
    return `${f}${l}`.toUpperCase();
  };

  const initials = getInitials(employee.firstName, employee.lastName);

  const handleAction = (
    action: 'view' | 'edit' | 'reassign-office' | 'change-email' | 'change-password' | 'delete'
  ) => {
    setShowPopover(false);
    if (action === 'view') {
      onView(employee);
    } else if (action === 'edit') {
      onEdit(employee);
    } else if (action === 'reassign-office') {
      onReassignFieldOffice?.(employee);
    } else if (action === 'change-email') {
      onChangeEmail?.(employee);
    } else if (action === 'change-password') {
      onChangePassword?.(employee);
    } else if (action === 'delete') {
      onDelete(employee);
    }
  };

  return (
    <View
      style={[
        styles.cardContainer,
        SHADOWS.card,
        isHovered && styles.cardHovered,
        showPopover && styles.cardActivePopover,
      ]}
      {...(Platform.OS === 'web'
        ? {
            onMouseEnter: () => setIsHovered(true),
            onMouseLeave: () => setIsHovered(false),
          }
        : {})}
    >
      {/* Click Outside Overlay for Popover */}
      {showPopover && (
        <Pressable
          style={styles.popoverBackdrop}
          onPress={() => setShowPopover(false)}
        />
      )}

      <View style={styles.cardMain}>
        {/* Left Section: Avatar */}
        <View style={styles.avatarWrapper}>
          <View style={[styles.avatarCircle, { backgroundColor: employee.avatarColor }]}>
            <Text style={styles.avatarInitials}>{initials}</Text>
          </View>
        </View>

        {/* Middle Section: Employee Details */}
        <View style={styles.infoSection}>
          <View style={styles.nameRow}>
            <Text style={styles.employeeName}>
              {employee.firstName} {employee.lastName}
            </Text>
          </View>

          <View style={styles.roleDeptRow}>
            <View style={styles.roleTag}>
              <Text style={styles.roleTagText}>{employee.role}</Text>
            </View>
            <Text style={styles.deptDivider}>•</Text>
            <Text style={styles.deptText} numberOfLines={1}>
              {employee.department}
            </Text>
          </View>

          <View style={styles.emailRow}>
            <Lucide name="mail" size={13} color={COLORS.neutral[400]} style={styles.emailIcon} />
            <Text style={styles.emailText} numberOfLines={1}>
              {employee.email}
            </Text>
          </View>

          <View style={styles.emailRow}>
            <Lucide name="map-pin" size={13} color={COLORS.brand[600]} style={styles.emailIcon} />
            <Text style={styles.emailText} numberOfLines={1}>
              {employee.fieldOffice || employee.location || 'Regional Main Office'}
            </Text>
          </View>
        </View>

        {/* Right Section: 3-Dotted Vertical Action Button & Popover Menu */}
        <View ref={menuBtnRef} collapsable={false} style={styles.actionMenuWrapper}>
          <Pressable
            style={[styles.threeDotsBtn, showPopover && styles.threeDotsBtnActive]}
            onPress={handleTogglePopover}
            accessibilityLabel="More Options"
          >
            <Lucide name="more-vertical" size={18} color={COLORS.neutral[600]} />
          </Pressable>
        </View>
      </View>

      <ActionPopoverMenu
        visible={showPopover}
        anchor={menuAnchor}
        onClose={() => {
          setShowPopover(false);
          setMenuAnchor(null);
        }}
        menuWidth={195}
        estimatedMenuHeight={220}
      >
        <Pressable style={styles.popoverItem} onPress={() => handleAction('view')}>
          <Lucide name="eye" size={15} color={COLORS.brand[700]} style={styles.popoverIcon} />
          <Text style={styles.popoverItemText}>View Details</Text>
        </Pressable>

        {canEdit && (
          <>
            <Pressable style={styles.popoverItem} onPress={() => handleAction('edit')}>
              <Lucide name="edit-2" size={15} color={COLORS.brand[700]} style={styles.popoverIcon} />
              <Text style={styles.popoverItemText}>Edit Employee</Text>
            </Pressable>

            <Pressable style={styles.popoverItem} onPress={() => handleAction('reassign-office')}>
              <Lucide name="repeat" size={15} color={COLORS.brand[700]} style={styles.popoverIcon} />
              <Text style={styles.popoverItemText}>Reassign Office</Text>
            </Pressable>

            <Pressable style={styles.popoverItem} onPress={() => handleAction('change-email')}>
              <Lucide name="mail" size={15} color={COLORS.brand[700]} style={styles.popoverIcon} />
              <Text style={styles.popoverItemText}>Change Email</Text>
            </Pressable>

            {!isSelf && onChangePassword !== undefined && (
              <Pressable style={styles.popoverItem} onPress={() => handleAction('change-password')}>
                <Lucide name="key" size={15} color={COLORS.brand[700]} style={styles.popoverIcon} />
                <Text style={styles.popoverItemText}>Change Password</Text>
              </Pressable>
            )}
          </>
        )}

        {canDelete && (
          <>
            <View style={styles.popoverDivider} />
            <Pressable style={styles.popoverItemDanger} onPress={() => handleAction('delete')}>
              <Lucide name="trash-2" size={15} color={COLORS.semantic.error} style={styles.popoverIcon} />
              <Text style={styles.popoverItemTextDanger}>Delete Employee</Text>
            </Pressable>
          </>
        )}
      </ActionPopoverMenu>
    </View>
  );
}
