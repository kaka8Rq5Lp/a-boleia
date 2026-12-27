import React from "react";
import { StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import { theme } from "../theme";

export interface TextInputFieldProps extends TextInputProps {
  label?: string;
  hint?: string;
  error?: string;
  containerStyle?: StyleProp<ViewStyle>;
}

export function TextInputField({ label, hint, error, containerStyle, multiline, ...inputProps }: TextInputFieldProps) {
  return (
    <View style={[styles.container, containerStyle]}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={theme.colors.textMuted}
        multiline={multiline}
        {...inputProps}
        style={[styles.input, multiline && styles.multiline, !!error && styles.inputError]}
      />
      {error ? <Text style={styles.error}>{error}</Text> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginBottom: theme.spacing.lg },
  label: { ...theme.typography.smallStrong, marginBottom: theme.spacing.sm },
  input: {
    height: theme.sizes.inputHeight,
    borderRadius: theme.radius.input,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.card,
    paddingHorizontal: theme.spacing.lg,
    fontSize: theme.typography.body.fontSize,
    color: theme.colors.text,
  },
  multiline: { height: undefined, minHeight: 96, paddingTop: theme.spacing.md, textAlignVertical: "top" },
  inputError: { borderColor: theme.colors.danger },
  hint: { ...theme.typography.small, marginTop: theme.spacing.xs },
  error: { ...theme.typography.small, color: theme.colors.danger, marginTop: theme.spacing.xs },
});
