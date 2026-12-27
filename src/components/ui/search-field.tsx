import React, { forwardRef } from 'react';
import { StyleProp, StyleSheet, TextInput, TextInputProps, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { IconButton } from '@/src/components/ui/icon-button';
import { palette } from '@/src/design/tokens';

type SearchFieldProps = TextInputProps & { containerStyle?: StyleProp<ViewStyle>; onClear?: () => void };

/** The one search box. */
export const SearchField = forwardRef<TextInput, SearchFieldProps>(function SearchField(
  { containerStyle, onClear, value, onChangeText, placeholder, ...input },
  ref
) {
  return (
    <View style={[styles.box, containerStyle]}>
      <Ionicons name="search" size={18} color={palette.inkMuted} />
      <TextInput
        ref={ref}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={palette.inkMuted}
        accessibilityLabel={placeholder}
        returnKeyType="search"
        autoCorrect={false}
        autoCapitalize="none"
        maxFontSizeMultiplier={1.4}
        selectionColor={palette.primary}
        style={styles.input}
        {...input}
      />
      {!!value && (
        <IconButton
          icon="close-circle"
          size={19}
          color={palette.inkMuted}
          label="Clear search"
          onPress={() => (onClear ? onClear() : onChangeText?.(''))}
        />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  box: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingLeft: 14,
    paddingRight: 2,
    borderRadius: 23,
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
  input: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 16, color: palette.ink, paddingVertical: 8 },
});
