import React from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useTheme } from '../theme/useTheme';
import { SHADOWS } from '../theme/tokens';

export interface ActionPopoverAnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function measureViewAnchor(
  ref: React.RefObject<View | null>,
  onMeasured: (rect: ActionPopoverAnchorRect) => void
): void {
  const node = ref.current;
  if (node === null) return;

  if (typeof node.measureInWindow === 'function') {
    node.measureInWindow((x, y, width, height) => {
      onMeasured({
        x: Number.isFinite(x) ? x : 0,
        y: Number.isFinite(y) ? y : 0,
        width: Number.isFinite(width) ? width : 0,
        height: Number.isFinite(height) ? height : 0,
      });
    });
    return;
  }

  if (typeof node.measure === 'function') {
    node.measure((_x, _y, width, height, pageX, pageY) => {
      onMeasured({
        x: Number.isFinite(pageX) ? pageX : 0,
        y: Number.isFinite(pageY) ? pageY : 0,
        width: Number.isFinite(width) ? width : 0,
        height: Number.isFinite(height) ? height : 0,
      });
    });
  }
}

export interface ActionPopoverMenuProps {
  visible: boolean;
  anchor: ActionPopoverAnchorRect | null;
  onClose: () => void;
  menuWidth?: number;
  estimatedMenuHeight?: number;
  children: React.ReactNode;
}

/**
 * Portal-rendered dropdown popover anchored to a trigger button's viewport rect.
 * Never clipped by ScrollView containers or hidden behind sibling cards/rows.
 */
export function ActionPopoverMenu({
  visible,
  anchor,
  onClose,
  menuWidth = 190,
  estimatedMenuHeight = 180,
  children,
}: ActionPopoverMenuProps) {
  const { colors, isDark } = useTheme();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  if (!visible || anchor === null) {
    return null;
  }

  const padding = 10;
  let left = anchor.x + anchor.width - menuWidth;
  if (left < padding) {
    left = padding;
  }
  if (left + menuWidth > windowWidth - padding) {
    left = Math.max(padding, windowWidth - menuWidth - padding);
  }

  let top = anchor.y + anchor.height + 6;
  if (top + estimatedMenuHeight > windowHeight - padding) {
    const flippedTop = anchor.y - estimatedMenuHeight - 6;
    top = flippedTop >= padding ? flippedTop : Math.max(padding, windowHeight - estimatedMenuHeight - padding);
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={onClose}
    >
      <View style={styles.modalRoot} pointerEvents="box-none">
        <Pressable
          style={styles.backdrop}
          onPress={(e) => {
            if ('stopPropagation' in e && typeof e.stopPropagation === 'function') {
              e.stopPropagation();
            }
            onClose();
          }}
        />
        <View
          style={[
            styles.menuSurface,
            SHADOWS.modal,
            {
              top,
              left,
              width: menuWidth,
              backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
              borderColor: colors.border,
            },
          ]}
        >
          {children}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    position: 'relative',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'transparent',
  },
  menuSurface: {
    position: 'absolute',
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 4,
    zIndex: 9999,
    elevation: 16,
  },
});
