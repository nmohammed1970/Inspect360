import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  StyleSheet,
  ScrollView,
  TextInput,
} from 'react-native';
import { ChevronDown, Check, Search } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing, typography, borderRadius, shadows } from '../../theme';
import { useTheme } from '../../contexts/ThemeContext';
import { useResponsive } from '../../hooks/useResponsive';

interface SelectOption {
  label: string;
  value: string;
  description?: string;
}

interface SelectProps {
  value?: string;
  options: SelectOption[];
  placeholder?: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  style?: any;
  testID?: string;
  /** Show search field in the sheet (default: true when 8+ options) */
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
  /** Sort options A–Z by label (default: true) */
  sortAlphabetically?: boolean;
}

function compareLabels(a: SelectOption, b: SelectOption) {
  return a.label.localeCompare(b.label, undefined, { sensitivity: 'base', numeric: true });
}

export default function Select({
  value,
  options,
  placeholder = 'Select...',
  onValueChange,
  disabled = false,
  style,
  testID,
  searchable,
  searchPlaceholder = 'Search...',
  emptyText = 'No results found.',
  sortAlphabetically = true,
}: SelectProps) {
  const theme = useTheme();
  const themeColors = theme?.colors ? theme.colors : colors;
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const insets = useSafeAreaInsets();
  const { modalMaxHeight } = useResponsive();
  const sheetMaxH = modalMaxHeight(0.75);

  const sortedOptions = useMemo(() => {
    if (!sortAlphabetically) return options;
    return [...options].sort(compareLabels);
  }, [options, sortAlphabetically]);

  const showSearch = searchable ?? sortedOptions.length >= 8;

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sortedOptions;
    return sortedOptions.filter((option) => {
      const haystack = `${option.label} ${option.description || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [sortedOptions, query]);

  const selectedOption = sortedOptions.find((opt) => opt.value === value);

  const handleSelect = (optionValue: string) => {
    onValueChange(optionValue);
    setIsOpen(false);
    setQuery('');
  };

  const handleClose = () => {
    setIsOpen(false);
    setQuery('');
  };

  return (
    <>
      <TouchableOpacity
        testID={testID}
        style={[
          styles.trigger,
          {
            backgroundColor: disabled ? themeColors.muted : themeColors.background,
            borderColor: themeColors.border?.DEFAULT || colors.border.DEFAULT,
          },
          disabled && styles.disabled,
          style,
        ]}
        onPress={() => !disabled && setIsOpen(true)}
        disabled={disabled}
        activeOpacity={0.7}
      >
        <Text
          style={[
            styles.triggerText,
            {
              color: selectedOption
                ? themeColors.text.primary
                : themeColors.text.muted,
            },
          ]}
          numberOfLines={1}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </Text>
        <ChevronDown
          size={20}
          color={themeColors.text.muted}
          style={[styles.chevron, isOpen && styles.chevronOpen]}
        />
      </TouchableOpacity>

      <Modal
        visible={isOpen}
        transparent
        animationType="slide"
        onRequestClose={handleClose}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={handleClose}
        >
          <View
            style={[
              styles.modalContent,
              {
                backgroundColor: themeColors.background,
                borderColor: themeColors.border?.DEFAULT || colors.border.DEFAULT,
                maxHeight: sheetMaxH,
                paddingBottom: Math.max(insets.bottom, spacing[2]),
              },
            ]}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: themeColors.text.primary }]}>
                {placeholder}
              </Text>
              <TouchableOpacity onPress={handleClose} style={styles.closeButton}>
                <Text style={[styles.closeButtonText, { color: themeColors.primary.DEFAULT }]}>
                  Done
                </Text>
              </TouchableOpacity>
            </View>

            {showSearch ? (
              <View
                style={[
                  styles.searchRow,
                  {
                    borderColor: themeColors.border?.DEFAULT || colors.border.DEFAULT,
                    backgroundColor: themeColors.muted || colors.muted,
                  },
                ]}
              >
                <Search size={18} color={themeColors.text.muted} />
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder={searchPlaceholder}
                  placeholderTextColor={themeColors.text.muted}
                  style={[styles.searchInput, { color: themeColors.text.primary }]}
                  autoCorrect={false}
                  autoCapitalize="none"
                  clearButtonMode="while-editing"
                />
              </View>
            ) : null}

            <ScrollView
              style={[styles.optionsList, { maxHeight: sheetMaxH - (showSearch ? 140 : 72) }]}
              keyboardShouldPersistTaps="handled"
            >
              {filteredOptions.length === 0 ? (
                <View style={styles.emptyState}>
                  <Text style={{ color: themeColors.text.muted }}>{emptyText}</Text>
                </View>
              ) : (
                filteredOptions.map((option) => {
                  const isSelected = option.value === value;
                  return (
                    <TouchableOpacity
                      key={option.value}
                      style={[
                        styles.option,
                        isSelected && {
                          backgroundColor:
                            themeColors.primary.light || `${themeColors.primary.DEFAULT}15`,
                        },
                      ]}
                      onPress={() => handleSelect(option.value)}
                      activeOpacity={0.7}
                    >
                      <View style={styles.optionTextWrap}>
                        <Text
                          style={[
                            styles.optionText,
                            {
                              color: isSelected
                                ? themeColors.primary.DEFAULT
                                : themeColors.text.primary,
                              fontWeight: isSelected
                                ? typography.fontWeight.semibold
                                : typography.fontWeight.normal,
                            },
                          ]}
                          numberOfLines={2}
                        >
                          {option.label}
                        </Text>
                        {option.description ? (
                          <Text
                            style={[styles.optionDescription, { color: themeColors.text.muted }]}
                            numberOfLines={1}
                          >
                            {option.description}
                          </Text>
                        ) : null}
                      </View>
                      {isSelected ? (
                        <Check size={20} color={themeColors.primary.DEFAULT} />
                      ) : null}
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    borderWidth: 1,
    borderRadius: borderRadius.md,
    minHeight: 44,
  },
  disabled: {
    opacity: 0.5,
  },
  triggerText: {
    fontSize: typography.fontSize.base,
    flex: 1,
    minWidth: 0,
  },
  chevron: {
    marginLeft: spacing[2],
  },
  chevronOpen: {
    transform: [{ rotate: '180deg' }],
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    borderTopLeftRadius: borderRadius.xl,
    borderTopRightRadius: borderRadius.xl,
    borderTopWidth: 1,
    width: '100%',
    ...shadows.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[4],
    borderBottomWidth: 1,
    borderBottomColor: colors.border.DEFAULT,
  },
  modalTitle: {
    fontSize: typography.fontSize.lg,
    fontWeight: typography.fontWeight.semibold,
  },
  closeButton: {
    paddingVertical: spacing[1],
    paddingHorizontal: spacing[2],
  },
  closeButtonText: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.medium,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    marginHorizontal: spacing[4],
    marginTop: spacing[3],
    marginBottom: spacing[2],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    borderWidth: 1,
    borderRadius: borderRadius.md,
  },
  searchInput: {
    flex: 1,
    fontSize: typography.fontSize.base,
    paddingVertical: spacing[1],
  },
  optionsList: {
    flexGrow: 0,
  },
  emptyState: {
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[6],
    alignItems: 'center',
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[4],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border.DEFAULT,
  },
  optionTextWrap: {
    flex: 1,
    minWidth: 0,
    marginRight: spacing[2],
  },
  optionText: {
    fontSize: typography.fontSize.base,
  },
  optionDescription: {
    fontSize: typography.fontSize.sm,
    marginTop: 2,
  },
});
